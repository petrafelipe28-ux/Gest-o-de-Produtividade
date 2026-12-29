import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['server/hybridDeletionFence.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {commitHybridDeletion}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const boundaryId='a'.repeat(64);
const input=()=>({id:'launch-1',boundaryId,requestId:'delete-1',deletedAt:'2026-12-23T12:00:00Z'});
const refs={record:{id:'launch-1'},tombstone:{id:'launch-1'}};
const guard={activeBoundaryId:boundaryId,writerFenced:true};
function fixture(){let tombstone,deleted=0,sets=0;return {tx:{
 get:async()=>({exists:()=>!!tombstone,data:()=>tombstone}),
 set:(_ref,data)=>{sets++;tombstone=data;},
 delete:()=>{deleted++;}
},counts:()=>({sets,deleted}),tombstone:()=>tombstone};}
test('deletion writes durable tombstone and removes live row in same transaction',async()=>{
 const m=fixture();const result=await commitHybridDeletion(m.tx,refs,input(),guard);
 assert.equal(result.replayed,false);assert.deepEqual(m.counts(),{sets:1,deleted:1});
 assert.equal(m.tombstone().boundaryId,boundaryId);
});
test('retry is idempotent and never deletes a newer live row',async()=>{
 const m=fixture();await commitHybridDeletion(m.tx,refs,input(),guard);
 const replay=await commitHybridDeletion(m.tx,refs,input(),guard);
 assert.equal(replay.replayed,true);assert.deepEqual(m.counts(),{sets:1,deleted:1});
});
test('conflicting deletion request cannot reuse a tombstone',async()=>{
 const m=fixture();await commitHybridDeletion(m.tx,refs,input(),guard);
 await assert.rejects(commitHybridDeletion(m.tx,refs,{...input(),requestId:'other'},guard),/conflicting_tombstone/);
 assert.deepEqual(m.counts(),{sets:1,deleted:1});
});
test('inactive writer and mismatched references cannot delete',async()=>{
 const m=fixture();
 await assert.rejects(commitHybridDeletion(m.tx,refs,input(),{...guard,writerFenced:false}),/authority_unverified/);
 await assert.rejects(commitHybridDeletion(m.tx,{...refs,record:{id:'other'}},input(),guard),/reference_mismatch/);
 assert.deepEqual(m.counts(),{sets:0,deleted:0});
});
