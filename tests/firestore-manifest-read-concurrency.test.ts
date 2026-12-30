import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readManifestPagesBounded,MANIFEST_READ_CONCURRENCY} from '../server/firestoreOperationalManifest.ts';

test('reads 100 immutable pages with at most eight simultaneous requests',async()=>{
 const ids=Array.from({length:100},(_,i)=>i);
 let active=0,maxActive=0;
 const result=await readManifestPagesBounded(ids,async(id,index)=>{
  active++;maxActive=Math.max(maxActive,active);
  await new Promise(resolve=>setTimeout(resolve,1));
  active--;
  return {index,rows:[{id}],bytes:2};
 });
 assert.equal(result.length,100);
 assert.deepEqual(result.map(x=>x.rows[0].id),ids);
 assert.ok(maxActive<=MANIFEST_READ_CONCURRENCY);
 assert.ok(maxActive>1);
});
test('failed immutable page read rejects instead of returning a partial snapshot',async()=>{
 const ids=Array.from({length:30},(_,i)=>i);
 await assert.rejects(readManifestPagesBounded(ids,async(id,index)=>{
  if(id===11)throw Error('FIRESTORE_PAGE_MISSING');
  return {index,rows:[{id}],bytes:2};
 }),/FIRESTORE_PAGE_MISSING/);
});
