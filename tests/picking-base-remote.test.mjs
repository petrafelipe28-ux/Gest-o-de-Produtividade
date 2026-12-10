import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
async function load(path){const b=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));}
const {resolvePickingMissing,pickingRemoteKey,selectPickingOutcome,parsePickingBaseCheck,PickingAutomaticLookupCooldown}=await load('server/pickingBaseRemote.ts');
const {PickingBaseIndex}=await load('server/pickingBaseReconciliation.ts');
const target={caixa:'1670373541',pedido:'546318185'};
const row={id:'cx_1670373541',...target,itens:8};
const source=(rows,rev=()=>Promise.resolve('v1'))=>({revision:rev,lookup:async(field,value)=>rows.filter(r=>String(r[field])===value).slice(0,2)});
const resolve=async(rows,src=source(rows),input=target)=>(await resolvePickingMissing([input],src)).get(pickingRemoteKey(input));
test('missing local box with exact authoritative document confirms eight real materials',async()=>{
 const local=new PickingBaseIndex().resolve([],target);
 assert.equal(local.kind,'missing');
 const remote=await resolve([row]);
 assert.deepEqual(remote,{kind:'confirmed',pedido:target.pedido,itens:8});
 assert.deepEqual(selectPickingOutcome(local,remote,true),remote);
 assert.equal(selectPickingOutcome(local,remote,false).kind,'unavailable');
});
test('no false confirmation: conflict, missing, invalid, duplicate, stale and outage',async()=>{
 assert.equal((await resolve([])).kind,'missing');
 assert.equal((await resolve([{...row,caixa:'1670373542'}])).kind,'conflict');
 assert.equal((await resolve([{...row,pedido:'546318186'}])).kind,'conflict');
 assert.equal((await resolve([row,{...row,id:'duplicate'}])).kind,'conflict');
 assert.equal((await resolve([row,{...row,id:'duplicate',caixa:'1670373542'}])).kind,'conflict');
 assert.equal((await resolve([{...row,itens:0}])).kind,'invalid');
 let rev=0;assert.equal((await resolve([row],source([row],async()=>String(++rev)))).kind,'unavailable');
 assert.equal((await resolve([],{revision:async()=>{throw Error('quota')},lookup:async()=>[]})).kind,'unavailable');
 assert.equal((await resolve([],{revision:async()=>'v1',lookup:async()=>{throw Error('timeout')}})).kind,'unavailable');
 assert.equal(selectPickingOutcome({kind:'conflict'},{kind:'confirmed',pedido:target.pedido,itens:8},true).kind,'conflict');
});
test('numeric historical IDs and missing order use exact match, not alias',async()=>{
 const numeric={...row,caixa:Number(row.caixa),pedido:Number(row.pedido)};
 assert.equal((await resolve([numeric])).kind,'confirmed');
 assert.deepEqual(await resolve([numeric],source([numeric]),{caixa:target.caixa,pedido:''}),{kind:'confirmed',pedido:target.pedido,itens:8});
 assert.equal(new PickingBaseIndex().resolve([numeric],target).kind,'confirmed');
 assert.equal((await resolvePickingMissing([],source([]))).size,0);
 await assert.rejects(()=>resolvePickingMissing(Array.from({length:33},()=>target),source([])),/Limite/);
});

test('manual save changes the snapshot and refreshes the exact picking index',async()=>{
 const index=new PickingBaseIndex(),before=[];
 assert.equal(index.resolve(before,target).kind,'missing');
 const after=[row,...before];
 const resolved=index.resolve(after,target);
 assert.deepEqual(resolved,{kind:'confirmed',pedido:target.pedido,itens:8});
 assert.deepEqual(selectPickingOutcome(resolved,{kind:'missing'},false),resolved);
 // A second manual save of the same document replaces rather than duplicates it.
 const next=[{...row,itens:9},...after.filter(x=>x.id!==row.id)];
 assert.deepEqual(index.resolve(next,target),{kind:'confirmed',pedido:target.pedido,itens:9});
 // Another missing box is not falsely confirmed by the first manual save.
 assert.equal(index.resolve(next,{caixa:'1670373542',pedido:'546318186'}).kind,'missing');
 assert.equal(index.resolve([...next,{...row,id:'duplicate'}],target).kind,'conflict');
});
test('preview validates real numeric IDs and preserves optional missing order',()=>{
 assert.deepEqual(parsePickingBaseCheck([target]),[target]);
 assert.deepEqual(parsePickingBaseCheck([{...target,pedido:''}]),[{...target,pedido:''}]);
 for(const bad of [[],[null],[{...target,caixa:'0000000000'}],[{...target,caixa:123}],[{...target,pedido:'0'}],[{...target,pedido:'abc'}]])assert.throws(()=>parsePickingBaseCheck(bad),/Informe/);
});

test('automatic misses have cooldown but a new box and explicit query are not blocked',async()=>{
 const cooldown=new PickingAutomaticLookupCooldown(),now=1000,other={caixa:'1670373542',pedido:'546318186'};
 assert.equal(cooldown.eligible(target,now),true);
 cooldown.record(target,{kind:'missing'},now);
 assert.equal(cooldown.eligible(target,now+30000),false);
 assert.equal(cooldown.eligible(other,now+30000),true);
 assert.equal(cooldown.eligible(target,now+6*60*60_000),true);
 // Explicit preflight is independent of the automatic budget.
 assert.equal((await resolve([row])).kind,'confirmed');
 cooldown.record(other,{kind:'unavailable'},now);
 assert.equal(cooldown.eligible(other,now+60_000),true);
 cooldown.prune([other]);assert.equal(cooldown.eligible(target,now),true);
});
