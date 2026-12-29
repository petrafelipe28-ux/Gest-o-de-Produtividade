import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/historicalReconciliationPlanner.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {planHistoricalBatch,verifyHistoricalDestination}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const rows=[{id:'c',items:3},{id:'a',items:1},{id:'b',items:2}];
test('pages deterministically and resumes after persisted checkpoint',()=>{
 const first=planHistoricalBatch(rows,'243',null,2);
 assert.deepEqual(first.rows.map(r=>r.id),['a','b']);
 const second=planHistoricalBatch(rows,'243',first.next,2);
 assert.deepEqual(second.rows.map(r=>r.id),['c']);
 assert.equal(second.complete,true);
 assert.deepEqual(planHistoricalBatch(rows,'243',second.next,2).rows,[]);
});
test('rejects revision change',()=>{
 const first=planHistoricalBatch(rows,'243',null,1);
 assert.throws(()=>planHistoricalBatch(rows,'244',first.next),/Checkpoint incompatível/);
});
test('rejects edited prefix even with unchanged revision',()=>{
 const first=planHistoricalBatch(rows,'243',null,1);
 assert.throws(()=>planHistoricalBatch(rows.map(r=>r.id==='a'?{...r,items:99}:r),'243',first.next),/Snapshot histórico alterado/);
});
test('rejects disappeared cursor',()=>{
 const first=planHistoricalBatch(rows,'243',null,1);
 assert.throws(()=>planHistoricalBatch(rows.filter(r=>r.id!=='a'),'243',first.next),/Cursor não existe/);
});
test('rejects duplicate ids',()=>assert.throws(()=>planHistoricalBatch([...rows,rows[0]],'243',null),/duplicados/));
test('rejects invalid batch limits',()=>assert.throws(()=>planHistoricalBatch(rows,'243',null,401),/limite inválido/));
test('compares destination by ID and full content',()=>{
 assert.deepEqual(verifyHistoricalDestination(rows,[rows[1],rows[0],rows[2]]),{ok:true,missing:[],different:[]});
 assert.deepEqual(verifyHistoricalDestination(rows,[rows[1],{id:'b',items:9}]),{ok:false,missing:['c'],different:['b']});
});

test('rejects future unprocessed record changes even when source revision is unchanged',()=>{
 const first=planHistoricalBatch(rows,'243',null,1);
 const changed=rows.map(r=>r.id==='c'?{...r,items:999}:r);
 assert.throws(()=>planHistoricalBatch(changed,'243',first.next,1),/Snapshot histórico alterado/);
});

test('canonical digest accepts equivalent objects with reordered properties',()=>{
 const initial=[{id:'a',nested:{b:2,a:1}},{id:'b',items:2}];
 const first=planHistoricalBatch(initial,'243',null,1);
 const reordered=[{nested:{a:1,b:2},id:'a'},{items:2,id:'b'}];
 assert.equal(planHistoricalBatch(reordered,'243',first.next,1).complete,true);
 assert.deepEqual(verifyHistoricalDestination(initial,reordered),{ok:true,missing:[],different:[]});
});
test('non-JSON historical values fail closed instead of being omitted from hashes',()=>{
 assert.throws(()=>planHistoricalBatch([{id:'a',missing:undefined}],'243',null),/indefinido/);
 assert.throws(()=>planHistoricalBatch([{id:'a',bad:NaN}],'243',null),/Número histórico inválido/);
});

test('destination reconciliation rejects duplicate source IDs instead of reporting success',()=>{
 assert.throws(()=>verifyHistoricalDestination([{id:'a',items:1},{id:'a',items:1}],[{id:'a',items:1}]),/Origem histórica duplicada/);
 assert.throws(()=>verifyHistoricalDestination([{id:'bad/id'}],[]),/Origem histórica duplicada ou inválida/);
});
