import test from 'node:test';
import assert from 'node:assert/strict';
import {stagePagesWithFailureCleanup} from '../server/firestoreManifestCleanup.ts';

test('cleanup only confirmed staged pages after pre-publication failure',async()=>{
 const removed=[];
 await assert.rejects(stagePagesWithFailureCleanup({deletePage:async(c,id)=>removed.push(`${c}/${id}`)},[[
  {collection:'a',id:'ok',write:async()=>{}},
  {collection:'a',id:'failed',write:async()=>{throw Error('offline')}},
 ]]),/offline/);
 assert.deepEqual(removed,['a/ok']);
});
test('does not delete pages on successful staging',async()=>{
 const removed=[];
 await stagePagesWithFailureCleanup({deletePage:async(...x)=>removed.push(x)},[[{collection:'a',id:'p',write:async()=>{}}]]);
 assert.equal(removed.length,0);
});
test('waits for all in-flight writes before deleting',async()=>{
 const events=[];
 await assert.rejects(stagePagesWithFailureCleanup({deletePage:async()=>events.push('delete')},[[
  {collection:'a',id:'p1',write:async()=>{throw Error('failed')}},
  {collection:'a',id:'p2',write:async()=>{await new Promise(r=>setTimeout(r,10));events.push('settled')}},
 ]]),/failed/);
 assert.deepEqual(events,['settled','delete']);
});
test('cleanup errors do not hide original stage failure',async()=>{
 await assert.rejects(stagePagesWithFailureCleanup({deletePage:async()=>{throw Error('delete failed')}},[[
  {collection:'a',id:'ok',write:async()=>{}},
  {collection:'a',id:'failed',write:async()=>{throw Error('stage failed')}},
 ]]),/stage failed/);
});
