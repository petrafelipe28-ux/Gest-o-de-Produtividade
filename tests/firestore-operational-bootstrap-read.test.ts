import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OPERATIONAL_COLLECTIONS,type OperationalCollection} from '../server/firestoreOperationalRepository.ts';
import {readStableOperationalBootstrap} from '../server/firestoreOperationalBootstrapRead.ts';

test('bootstrap validates two complete passes of every operational collection',async()=>{
 const calls=new Map<string,number>();
 const recovered=await readStableOperationalBootstrap({loadRequired:async name=>{
  calls.set(name,(calls.get(name)||0)+1);
  return {revision:3,rows:[{id:name}]};
 }});
 assert.equal(recovered.length,OPERATIONAL_COLLECTIONS.length);
 for(const name of OPERATIONAL_COLLECTIONS)assert.equal(calls.get(name),2);
});
test('bootstrap aborts when a collection revision changes between passes',async()=>{
 let reads=0;
 await assert.rejects(readStableOperationalBootstrap({loadRequired:async name=>{
  if(name==='lancamentos')reads++;
  return {revision:name==='lancamentos'&&reads===2?2:1,rows:[]};
 }}),/FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED/);
});
test('bootstrap aborts when contents change without revision increment',async()=>{
 let reads=0;
 await assert.rejects(readStableOperationalBootstrap({loadRequired:async name=>{
  if(name==='confirmacoes_lancamentos')reads++;
  return {revision:1,rows:name==='confirmacoes_lancamentos'&&reads===2?[{id:'changed'}]:[]};
 }}),/FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED/);
});
test('bootstrap aborts on a missing required collection without fallback',async()=>{
 await assert.rejects(readStableOperationalBootstrap({loadRequired:async (name:OperationalCollection)=>{
  if(name==='auditorias_retiradas')throw Error('FIRESTORE_OPERATIONAL_REQUIRED_MISSING');
  return {revision:1,rows:[]};
 }}),/FIRESTORE_OPERATIONAL_REQUIRED_MISSING/);
});

test('bootstrap tolerates Firestore object key reordering without hiding content changes',async()=>{
 let pass=0;
 const result=await readStableOperationalBootstrap({loadRequired:async name=>{
  if(name==='caixas_base'){
   pass++;
   return {revision:1,rows:pass===1?[{id:'box',nested:{a:1,b:2}}]:[{nested:{b:2,a:1},id:'box'}]};
  }
  return {revision:1,rows:[]};
 }});
 assert.equal(result.length,OPERATIONAL_COLLECTIONS.length);
});
