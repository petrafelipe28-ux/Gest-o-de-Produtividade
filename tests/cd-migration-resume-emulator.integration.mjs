import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,runTransaction,setDoc} from 'firebase/firestore';
import {readFile} from 'node:fs/promises';
import {plan} from '../scripts/cd-migration-batch-plan.mjs';
import {executePlan} from '../scripts/cd-migration-executor.mjs';
import {decode,encode,assertFinalizationComplete} from '../scripts/cd-migration-finalize.mjs';

test('existing planner and executor resume create-only batches in a local emulator',{skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082',timeout:90000},async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-cd-validation',firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}});
 try{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore();
   const rows=Array.from({length:260},(_,i)=>({collection:'caixas_base',id:`fixture-${String(i).padStart(3,'0')}`,data:{id:`fixture-${String(i).padStart(3,'0')}`,caixa:`CX-${i}`,pedido:'fixture',itens:i+1}}));
   const migration=plan(rows);assert.equal(migration.batches.length,2);
   const ref=name=>{const prefix='projects/cd-produtividade/databases/(default)/documents/';assert(name.startsWith(prefix));return doc(db,...name.slice(prefix.length).split('/'));};
   let commits=0,stop=true,lost=true;
   const io={decode,reserve:async({writes})=>{if(stop&&commits===1&&writes)throw Error('simulated_interruption');},
    getReceipt:async name=>{const s=await getDoc(ref(name));return s.exists()?s.data():null;},
    commit:async body=>{await runTransaction(db,async tx=>{for(const w of body.writes){const snap=await tx.get(ref(w.update.name));if(snap.exists())throw Error('already_exists');}for(const w of body.writes)tx.set(ref(w.update.name),decode(w.update.fields));});commits++;if(lost){lost=false;throw Error('simulated_lost_response');}return {writeResults:body.writes.map(()=>({}))};},
    // Read back the emulator values, not the source plan's encoded fields.
    getDocuments:async names=>Promise.all(names.map(async name=>{const s=await getDoc(ref(name));return {name,fields:encode(s.data())};}))};
   await assert.rejects(executePlan(migration,io),/simulated_interruption/);
   assert.equal(commits,1);stop=false;
   const resumed=await executePlan(migration,io);assert.deepEqual([resumed.resumed,resumed.committed,resumed.verified],[249,11,260]);
   const again=await executePlan(migration,io);assert.deepEqual([again.resumed,again.committed,again.verified],[260,0,260]);
   const segmented={maxNewWrites:9000,verificationCheckpoints:true,maxVerificationReads:100};
   let verification=await executePlan(migration,io,segmented);assert.equal(verification.complete,false);assert.equal(verification.verified,100);
   // A writer bypassing the application fence can mutate an already verified
   // document between windows. Reused receipts alone must never grant authority.
   await setDoc(ref(migration.batches[0].body.writes[0].update.name),{id:'changed-after-readback',caixa:'tampered',pedido:'fixture',itens:1});
   verification=await executePlan(migration,io,segmented);assert.equal(verification.complete,false);assert.equal(verification.verified,200);
   verification=await executePlan(migration,io,segmented);assert.equal(verification.complete,true);assert.equal(verification.verified,260);assert.equal(verification.reusedVerification,200);
   assert.throws(()=>assertFinalizationComplete(verification,migration.documents),/destination_stability_unverified/);
   await setDoc(ref(migration.batches[0].body.writes.at(-1).update.name),{planId:'different',index:0,checksum:'bad',count:249});
   await assert.rejects(executePlan(migration,io),/receipt_conflict/);
  });
 }finally{await env.cleanup();}
});
