import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoverFirestorePages as recover} from '../server/firestoreRecoveryPages.ts';
const data=Array.from({length:501},(_,i)=>({id:String(i),value:i}));
test('all rows recovered in bounded pages including final short page',async()=>{
 const sizes=[];const result=await recover(async(after,n)=>{sizes.push(n);return data.slice(after?Number(after.id)+1:0,(after?Number(after.id)+1:0)+n);},{pageSize:250,maxPages:4});
 assert.deepEqual(result,data);assert.deepEqual(sizes,[250,250,250]);
});
test('exact page multiple requires EOF, no fabricated completeness',async()=>{
 const rows=[{id:'a'},{id:'b'}];
 await assert.rejects(recover(async()=>rows,{pageSize:2,maxPages:1}),{code:'FIRESTORE_RECOVERY_LIMIT'});
 const out=await recover(async(after)=>after?[]:rows,{pageSize:2,maxPages:2});assert.deepEqual(out,rows);
});
test('bounded requested history returns exact requested count',async()=>{
 const sizes=[];const out=await recover(async(after,n)=>{sizes.push(n);const i=after?Number(after.id)+1:0;return data.slice(i,i+n);},{pageSize:250,maxPages:2,maximumRows:251});assert.equal(out.length,251);assert.deepEqual(sizes,[250,1]);
});
test('failures, repeated cursors and oversized pages reject without returning partial rows',async()=>{
 await assert.rejects(recover(async(after)=>{if(after)throw Error('offline');return [{id:'a'}];},{pageSize:1,maxPages:3}),/offline/);
 await assert.rejects(recover(async()=>[{id:'a'}],{pageSize:1,maxPages:3}),/duplicado/);
 await assert.rejects(recover(async()=>[{id:'a'},{id:'b'}],{pageSize:1,maxPages:3}),/inválida/);
});
