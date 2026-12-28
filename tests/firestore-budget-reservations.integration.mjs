import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc} from 'firebase/firestore';
import {reserveFirestoreBudget} from '../server/firestoreBudgetReservations.ts';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

test('shared reservation transaction persists, replays and rejects conflicts',{skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18083',timeout:30000},async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-cd-budget',firestore:{host:'127.0.0.1',port:18083,rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}});
 try{await env.clearFirestore();await (async context=>{
  const db=context.firestore(),request={day:'2026-12-21',id:'a'.repeat(32),kind:'reads',amount:128,baseline:{reads:0,writes:0,deletes:0},limits:{reads:50000,writes:20000,deletes:20000},scope:'operational'};
  const first=await reserveFirestoreBudget(db,request);assert.equal(first.replayed,false);
  const again=await reserveFirestoreBudget(db,request);assert.equal(again.replayed,true);
  await assert.rejects(reserveFirestoreBudget(db,{...request,amount:129}),{code:'FIRESTORE_RESERVATION_CONFLICT'});
  const record=(await getDoc(doc(db,'_migration_budgets','2026-12-21'))).data();assert.equal(record.reads,136);assert.equal(record.writes,2);
  await assert.rejects(reserveFirestoreBudget(db,{...request,id:'b'.repeat(32),amount:50000}),{code:'FIRESTORE_BUDGET'});
  await reserveFirestoreBudget(db,{...request,id:'c'.repeat(32),baseline:{...request.baseline,reads:5}});
  await reserveFirestoreBudget(db,{...request,id:'d'.repeat(32)});
  const renewed=(await getDoc(doc(db,'_migration_budgets','2026-12-21'))).data();
  assert.equal(renewed.readsBaseline,5);assert.equal(renewed.reads,3*136);
 })(env.authenticatedContext('PLBc4nourMW6OsxipJWzVPop3Qg2'));}finally{await env.cleanup();}
});
test('separate processes reserve distinct blocks and a crashed process receipt is replayed',{skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18083',timeout:60000},async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-cd-budget',firestore:{host:'127.0.0.1',port:18083,rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}});
 const run=promisify(execFile),fixture=fileURLToPath(new URL('./fixtures/firestore-budget-process.mjs',import.meta.url));
 try{await env.clearFirestore();
  const ids=['a','b','c','d'].map(c=>c.repeat(32));
  const results=await Promise.all(ids.map(id=>run(process.execPath,[fixture,id],{env:process.env,timeout:25000})));
  assert(results.every(x=>JSON.parse(x.stdout).replayed===false));
  const crashId='e'.repeat(32);await assert.rejects(run(process.execPath,[fixture,crashId,'crash'],{env:process.env,timeout:25000}));
  assert.equal(JSON.parse((await run(process.execPath,[fixture,crashId],{env:process.env,timeout:25000})).stdout).replayed,true);
  await env.withSecurityRulesDisabled(async ctx=>{const data=(await getDoc(doc(ctx.firestore(),'_migration_budgets','2026-12-21'))).data();assert.equal(data.reads,5*136);assert.equal(data.writes,10);});
 }finally{await env.cleanup();}
});
