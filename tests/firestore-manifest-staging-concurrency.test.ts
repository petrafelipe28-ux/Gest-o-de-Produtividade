import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stagePagesWithFailureCleanup,MANIFEST_STAGE_CONCURRENCY} from '../server/firestoreManifestCleanup.ts';

test('stages 100 immutable pages with bounded parallelism',async()=>{
 let active=0,maxActive=0,completed=0;
 const tasks=Array.from({length:100},(_,i)=>({
  collection:'caixas_base',id:'page'+i,
  async write(){
   active++;maxActive=Math.max(maxActive,active);
   await new Promise(resolve=>setTimeout(resolve,1));
   completed++;active--;
  }
 }));
 await stagePagesWithFailureCleanup({},[tasks]);
 assert.equal(completed,100);
 assert.ok(maxActive<=MANIFEST_STAGE_CONCURRENCY);
 assert.ok(maxActive>1);
});

test('waits for all writes before cleaning successfully staged pages on failure',async()=>{
 let active=0,deletedWhileActive=false;
 const staged=new Set<string>(),deleted=new Set<string>();
 const tasks=Array.from({length:30},(_,i)=>({
  collection:'caixas_base',id:'p'+i,
  async write(){
   active++;
   await new Promise(resolve=>setTimeout(resolve,i===0?1:2));
   active--;
   if(i===11)throw Error('STAGING_FAILED');
   staged.add('p'+i);
  }
 }));
 await assert.rejects(stagePagesWithFailureCleanup({
  async deletePage(_collection,id){
   if(active>0)deletedWhileActive=true;
   deleted.add(id);
  }
 },[tasks]),/STAGING_FAILED/);
 assert.equal(deletedWhileActive,false);
 assert.equal(deleted.size,29);
 assert.deepEqual(deleted,staged);
});

test('uncertain failed page is never deleted',async()=>{
 const deleted:string[]=[];
 await assert.rejects(stagePagesWithFailureCleanup({
  async deletePage(_collection,id){deleted.push(id)}
 },[[{collection:'caixas_base',id:'success',async write(){}},
    {collection:'caixas_base',id:'failed',async write(){throw Error('timeout')}}]]),/timeout/);
 assert.deepEqual(deleted,['success']);
});
