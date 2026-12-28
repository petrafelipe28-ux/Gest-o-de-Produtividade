import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {migrationFixture} from '../scripts/cd-migration-self-test.mjs';
import {reconcile,requireImportable} from '../scripts/cd-migration-reconcile.mjs';
import {plan} from '../scripts/cd-migration-batch-plan.mjs';
import {executePlan,providerDay} from '../scripts/cd-migration-executor.mjs';
import {existingDocumentNames} from '../scripts/cd-migration-firestore-preflight.mjs';

test('legacy real-write entry points require explicit read-only override before any connection',()=>{
 const env={CD_MIGRATION_CAPTURE_AUTHORIZED:'yes',CD_MIGRATION_PAUSED:'yes',
  CD_MIGRATION_FREEZE_AT:'2026-12-23T12:00:00Z',CD_MIGRATION_EXPECTED_COMMIT:'a'.repeat(40),
  CD_MIGRATION_FIRESTORE_BASELINE_PROJECT:'cd-produtividade',CD_MIGRATION_FIRESTORE_BASELINE_DAY:providerDay(),
  CD_MIGRATION_FIRESTORE_BASELINE_AT:new Date().toISOString(),CD_MIGRATION_FIRESTORE_READS_BASELINE:'0',
  CD_MIGRATION_FIRESTORE_WRITES_BASELINE:'0',CD_MIGRATION_FIRESTORE_DELETES_BASELINE:'0'};
 for(const [script,arg] of [['scripts/cd-migration-operational-import.mjs','--import'],['scripts/cd-migration-finalize.mjs','--execute']]){
  for(const flags of [{},{DRY_RUN:'false'},{READ_ONLY:'false'},{DRY_RUN:'true',READ_ONLY:'false'}]){
   const child=spawnSync(process.execPath,['--experimental-strip-types',script,arg],{env:{...env,...flags},encoding:'utf8',timeout:5000});
   assert.equal(child.status,1);assert.match(child.stderr,/read_only_mode/);
  }
 }
});

test('Firestore batchGet preflight requires each requested response exactly once',()=>{
 const names=['a','b'];assert.deepEqual(existingDocumentNames(names,[{missing:'a'},{found:{name:'b',fields:{secret:'not returned'}}}]),['b']);
 for(const replies of [[{missing:'a'}],[{missing:'a'},{missing:'a'}],[{missing:'a'},{found:{name:'foreign'}}],[{missing:'a',found:{name:'a'}},{missing:'b'}]])
  assert.throws(()=>existingDocumentNames(names,replies),/destination_preflight_invalid/);
});

function fixture(){
 const {snapshot}=migrationFixture(501),p=plan(requireImportable(reconcile(snapshot)).records),docs=new Map();
 let commits=0;
 const io={reserve:async()=>{},decode:f=>f,
  getReceipt:async name=>{
   const f=docs.get(name)?.fields;
   return f?{planId:f.planId.stringValue,index:Number(f.index.integerValue),checksum:f.checksum.stringValue,count:Number(f.count.integerValue)}:null;
  },
  findExisting:async names=>names.filter(name=>docs.has(name)),
  commit:async body=>{
   for(const w of body.writes)if(docs.has(w.update.name))throw Error('exists');
   for(const w of body.writes)docs.set(w.update.name,structuredClone(w.update));
   commits++;return {writeResults:body.writes.map(()=>({}))};
  },
  getDocuments:async names=>names.map(n=>docs.get(n))
 };
 return {p,io,docs,get commits(){return commits;}};
}
test('conflicting late checkpoint stops before all business writes',async()=>{
 const f=fixture(),original=f.io.getReceipt,last=f.p.batches.at(-1).body.writes.at(-1).update.name;
 f.io.getReceipt=async name=>name===last?{planId:'unrelated'}:original(name);
 await assert.rejects(executePlan(f.p,f.io),/receipt_conflict/);
 assert.equal(f.commits,0);assert.equal(f.docs.size,0);
});
test('occupied destination in a later batch blocks all new commits',async()=>{
 const f=fixture(),name=f.p.batches.at(-1).body.writes[0].update.name;
 f.docs.set(name,{name,fields:{synthetic:{stringValue:'occupied'}}});
 await assert.rejects(executePlan(f.p,f.io),/destination_preoccupied/);
 assert.equal(f.commits,0);assert.equal(f.docs.size,1);
});
test('preflight outage or malformed result fails closed',async()=>{
 for(const findExisting of [async()=>{throw Error('offline');},async()=>['foreign']]){
  const f=fixture();f.io.findExisting=findExisting;
  await assert.rejects(executePlan(f.p,f.io),/offline|destination_preflight_invalid/);assert.equal(f.commits,0);
 }
});
test('confirmed batches can be resumed with full preflight and readback',async()=>{
 const f=fixture(),limit=f.p.batches[0].chargedWrites;
 const first=await executePlan(f.p,f.io,{maxNewWrites:limit});assert.equal(first.complete,false);
 let next=first;while(!next.complete)next=await executePlan(f.p,f.io,{maxNewWrites:limit});
 assert.equal(next.verified,f.p.documents);const commits=f.commits;
 const retry=await executePlan(f.p,f.io);assert.equal(retry.resumed,f.p.documents);assert.equal(f.commits,commits);
});
