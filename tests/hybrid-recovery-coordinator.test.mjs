import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['server/hybridRecoveryCoordinator.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {recoverHybridSnapshot}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const id='a'.repeat(64),digest='b'.repeat(64);
function fixture(){
 const marker={version:1,state:'active',id,sourceRevision:'243',sourceDigest:digest,activatedAt:'2026-12-23T12:00:00Z'};
 const redis={rows:[{id:'old',items:1}],complete:true,revision:'243',digest};
 const firestore={rows:[{id:'new',items:2}],complete:true,revision:'r1'};
 const tombstones={rows:[],complete:true,revision:'r1'};
 return {marker,redis,firestore,tombstones,adapters:()=>({
  boundary:async()=>marker,redis:async()=>redis,destinationRevisions:async()=>({firestore:firestore.revision,tombstones:tombstones.revision}),firestore:async()=>firestore,tombstones:async()=>tombstones
 })};
}
test('restart recovers both histories only with durable active boundary',async()=>{
 const x=fixture();const a=await recoverHybridSnapshot(x.adapters());
 const b=await recoverHybridSnapshot(x.adapters());
 assert.deepEqual(a.rows.map(r=>r.id),['new','old']);
 assert.deepEqual(a,b);
});
test('prepared marker cannot enable hybrid recovery',async()=>{
 const x=fixture();x.marker.state='prepared';
 await assert.rejects(recoverHybridSnapshot(x.adapters()),/boundary_not_active/);
});
test('source mutation with same Redis revision blocks recovery',async()=>{
 const x=fixture();x.redis.digest='c'.repeat(64);
 await assert.rejects(recoverHybridSnapshot(x.adapters()),/source_changed_or_incomplete/);
});
test('incomplete Firestore or tombstone page blocks recovery',async()=>{
 for(const field of ['firestore','tombstones']){
  const x=fixture();x[field].complete=false;
  await assert.rejects(recoverHybridSnapshot(x.adapters()),/destination_incomplete/);
 }
});
test('conflicting imported history blocks restart rather than dropping Redis rows',async()=>{
 const x=fixture();x.firestore.rows.push({id:'old',items:999});
 await assert.rejects(recoverHybridSnapshot(x.adapters()),/HYBRID_READ_CONFLICT/);
});
test('Firestore read outage fails without producing a partial snapshot',async()=>{
 const x=fixture();const adapter=x.adapters();
 adapter.firestore=async()=>{throw Error('Firestore unavailable');};
 await assert.rejects(recoverHybridSnapshot(adapter),/Firestore unavailable/);
});
test('mutation between the Firestore and tombstone scans blocks the mixed snapshot',async()=>{
 const x=fixture(),adapter=x.adapters();
 adapter.tombstones=async()=>{x.firestore.revision='r2';return x.tombstones;};
 await assert.rejects(recoverHybridSnapshot(adapter),/destination_changed_during_recovery/);
});
test('refuses missing destination fence and revisions that do not match scans',async()=>{
 const x=fixture(),missing=x.adapters();delete missing.destinationRevisions;
 await assert.rejects(recoverHybridSnapshot(missing),/destination_revision_fence_required/);
 const y=fixture(),mismatch=y.adapters();mismatch.destinationRevisions=async()=>({firestore:'old',tombstones:'r1'});
 await assert.rejects(recoverHybridSnapshot(mismatch),/destination_changed_during_recovery/);
});
