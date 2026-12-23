import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridReadReconciliation.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {reconcileHybridRows}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const boundaryId='a'.repeat(64);
const base=()=>({redisHistorical:[{id:'old',items:2},{id:'imported',items:1}],firestoreRows:[{items:1,id:'imported'},{id:'new',items:3}],tombstones:[],boundaryId,sourceComplete:true,destinationComplete:true,tombstonesComplete:true});
test('union includes new Firestore rows and unimported Redis history',()=>{
 const r=reconcileHybridRows(base());
 assert.deepEqual(r.rows.map(x=>x.id),['imported','new','old']);
 assert.deepEqual([r.historical,r.imported,r.firestoreOnly],[2,1,1]);
});
test('durable deletion prevents resurrection of unimported Redis history',()=>{
 const x=base();x.tombstones=[{id:'old',boundaryId,deletedAt:'2026-12-23T12:00:00Z'}];
 const r=reconcileHybridRows(x);assert.deepEqual(r.rows.map(x=>x.id),['imported','new']);
});
test('conflicting duplicate identity blocks reads rather than overwriting',()=>{
 const x=base();x.firestoreRows[0].items=999;
 assert.throws(()=>reconcileHybridRows(x),/HYBRID_READ_CONFLICT/);
});
test('incomplete sources fail closed',()=>{
 for(const key of ['sourceComplete','destinationComplete','tombstonesComplete']){
  const x=base();x[key]=false;assert.throws(()=>reconcileHybridRows(x),/HYBRID_READ_INCOMPLETE_SOURCE/);
 }
});
test('duplicate IDs and wrong boundary tombstones fail closed',()=>{
 const x=base();x.redisHistorical.push({...x.redisHistorical[0]});
 assert.throws(()=>reconcileHybridRows(x),/HYBRID_READ_INVALID_REDIS/);
 const y=base();y.tombstones=[{id:'old',boundaryId:'b'.repeat(64),deletedAt:'2026-12-23T12:00:00Z'}];
 assert.throws(()=>reconcileHybridRows(y),/HYBRID_READ_INVALID_TOMBSTONE/);
});
test('nonserializable fields cannot bypass comparison',()=>{
 const x=base();x.redisHistorical[0].unknown=undefined;
 assert.throws(()=>reconcileHybridRows(x),/HYBRID_READ_INVALID_VALUE/);
});
