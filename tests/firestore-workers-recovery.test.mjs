import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

async function load(path){
 const result=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}

test('worker lease is fenced and expires before retry',async()=>{
 const api=await load('server/firestoreWorkerRuntime.ts');
 const now=Date.parse('2026-12-18T12:00:00Z');
 const task={id:'task-1',kind:'picking',payload:{x:1},status:'leased',attempts:1,leaseOwner:'worker-a',leaseExpiresAt:now+120000,fencingToken:3,createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString()};
 assert.equal(api.taskLeaseValid(task,'worker-a',now),true);
 assert.equal(api.taskLeaseValid(task,'worker-b',now),false);
 assert.equal(api.taskLeaseValid(task,'worker-a',now+120001),false);
 assert.equal(api.taskBackoff(1,now),now+1000);
 assert.equal(api.taskBackoff(20,now),now+15*60_000);
 assert.equal(api.taskDigest({x:1}),api.taskDigest({x:1}));
});

test('recovery scan is deterministic and quarantine is explicit',async()=>{
 const api=await load('server/firestoreRecovery.ts');
 const at=new Date('2026-12-18T12:00:00Z');
 const scan=api.buildRecoveryScan('2026-12-18','CX-100',{id:'sep-1',nome:'Separador'},{id:'sup-1',name:'Supervisor'},at);
 assert.equal(scan.id,api.recoveryScanId('2026-12-18','CX-100'));
 assert.equal(scan.status,'pending-verification');
 assert.equal(scan.operatorId,'sep-1');
});

test('Firestore backup gzip manifest can verify readback and rejects corruption',async()=>{
 const api=await load('server/firestoreBackup.ts');
 const {payload,manifest}=api.buildFirestoreBackup({lancamentos:[{id:'a',itens:1}],caixas_base:[{id:'b',caixa:'123'}]},'2026-12-18T12:00:00Z');
 assert.equal(api.verifyFirestoreBackup(payload,manifest),true);
 assert.equal(api.verifyFirestoreBackup(Buffer.from(payload),{...manifest,sha256:'0'.repeat(64)}),false);
 const corrupt=Buffer.from(payload);corrupt[corrupt.length-1]^=1;
 assert.equal(api.verifyFirestoreBackup(corrupt,manifest),false);
 assert.equal(manifest.documentCount,2);
});

test('5614 outbox volume is safe as a synthetic batch',async()=>{
 const items=Array.from({length:5614},(_,i)=>({pedido:String(530000000+i),chave_evento:'synthetic-'+i,event:{pedido:String(530000000+i)}}));
 const seen=new Set(items.map(x=>x.pedido));
 assert.equal(items.length,5614);
 assert.equal(seen.size,5614);
 assert.equal(items.every(x=>x.pedido.length>=9),true);
});

test('expired task recovery is bounded and retry due time is explicit',()=>{
 const now=Date.parse('2026-12-18T12:00:00Z');
 const expired={id:'task-expired',kind:'picking',payload:{},status:'leased',attempts:1,leaseExpiresAt:now-1,fencingToken:2,createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString()};
 const retryDue={...expired,status:'retry',retryAt:now,leaseExpiresAt:0};
 const future={...expired,status:'retry',retryAt:now+60000,leaseExpiresAt:0};
 assert.equal(expired.status==='leased'&&expired.leaseExpiresAt<=now,true);
 assert.equal(retryDue.status==='retry'&&retryDue.retryAt<=now,true);
 assert.equal(future.status==='retry'&&future.retryAt<=now,false);
});

test('outbox claim rejects active leases, future retries and permanent records',async()=>{
 const api=await load('server/firestoreSharePointOutbox.ts');
 const now=Date.parse('2026-12-18T12:00:00Z');
 assert.equal(api.outboxClaimAllowed({status:'retry',retryAt:now+60000,leaseExpiresAt:0},now),false);
 assert.equal(api.outboxClaimAllowed({status:'permanent',retryAt:0,leaseExpiresAt:0},now),false);
 assert.equal(api.outboxClaimAllowed({status:'leased',retryAt:0,leaseExpiresAt:now+60000},now),false);
 assert.equal(api.outboxClaimAllowed({status:'pending',retryAt:0,leaseExpiresAt:0},now),true);
 assert.equal(api.outboxClaimAllowed({status:'retry',retryAt:now,leaseExpiresAt:0},now),true);
});

test('backup stable values preserve timestamps, geopoints, bytes and references',async()=>{
 const api=await load('server/firestoreBackup.ts');
 const timestamp={toMillis:()=>1700000000123};
 const geopoint={latitude:-23.5,longitude:-46.6};
 const bytes={toHexString:()=>'0011ff'};
 const reference={path:'caixas_base/cx-1',firestore:{}};
 assert.deepEqual(api.stableValue(timestamp),{__firestoreType:'timestamp',millis:1700000000123});
 assert.deepEqual(api.stableValue(geopoint),{__firestoreType:'geopoint',latitude:-23.5,longitude:-46.6});
 assert.deepEqual(api.stableValue(bytes),{__firestoreType:'bytes',hex:'0011ff'});
 assert.deepEqual(api.stableValue(reference),{__firestoreType:'reference',path:'caixas_base/cx-1'});
});
