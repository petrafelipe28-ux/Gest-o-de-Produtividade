import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
async function load(path){const b=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));}
const {resolvePickingMissing,pickingRemoteKey,selectPickingOutcome}=await load('server/pickingBaseRemote.ts');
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
