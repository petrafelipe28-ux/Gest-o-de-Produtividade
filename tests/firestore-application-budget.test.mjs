import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ResourceBudgetManager} from '../server/resourceBudgetManager.ts';
import {applicationBudgetEnabled,nextLedger,applicationCaps} from '../server/firestoreApplicationBudget.ts';

const cloud={FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',
 FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_BACKEND_DATABASE_ID:'(default)',
 FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_API_KEY:'test-placeholder',FIRESTORE_ONLY:'true',
 FIRESTORE_BACKEND_UID:'1BpEc97g8WRY2aFzvomjwX1BPso2',FIRESTORE_APP_BUDGET_MODE:'bounded-v1'};
const req={day:'2026-12-30',id:'0123456789012345',amount:10,kind:'reads',scope:'operational',
 applicationOnly:true,baseline:null,limits:{reads:50000,writes:20000,deletes:20000}};
test('requires opt-in and exact cloud target, never a fallback for stale measurements',async()=>{
 for(const change of [{FIRESTORE_ONLY:'false'},{FIRESTORE_APP_BUDGET_MODE:undefined},{FIRESTORE_BACKEND_UID:'other'},
  {FIRESTORE_USAGE_BASELINE_AT:'2026-12-10T05:45:00Z'},{FIRESTORE_USAGE_BASELINE_PROJECT:'other'},{FIRESTORE_DAILY_READS_BASELINE:'0'}]){
  const env={...cloud,...change};
  assert.equal(applicationBudgetEnabled(env),false);
  const m=new ResourceBudgetManager(env);
  await assert.rejects(m.firestore('reads',1,async()=>assert.fail()),{code:'FIRESTORE_USAGE_UNKNOWN'});
 }
});
test('restart, concurrency, independent daily caps, transaction overhead and Pacific rollover',async()=>{
 let now=Date.parse('2026-12-30T23:59:00Z');
 const ledger=new Map();
 const launch=()=>{
  const m=new ResourceBudgetManager(cloud,()=>now);
  m.attachFirestoreReservationStore(async r=>{
   assert.equal(r.baseline,null);
   const reserved=nextLedger(ledger.get(r.day),r);
   ledger.set(r.day,reserved);
   return {...r,replayed:false,reserved};
  });
  return m;
 };
 const m=launch();
 await Promise.all(Array.from({length:100},()=>m.firestore('reads',1,async()=>true)));
 const state=m.snapshot().firestore;
 assert.equal(state.dailyBaselineKnown,false);
 assert.equal(state.readsRemaining,null);
 assert.equal(state.applicationBudget.lastConfirmedReservations.reads,136);
 assert.equal(ledger.get(req.day).readsBaseline,null);
 const restarted=launch();
 await restarted.firestore('writes',1,async()=>true);
 assert.equal(ledger.get(req.day).writes,36);
 assert.equal(ledger.get(req.day).reads,144);
 await restarted.firestore('deletes',1000,async()=>true);
 await assert.rejects(launch().firestore('deletes',1,async()=>assert.fail()),{code:'FIRESTORE_BUDGET'});
 now=Date.parse('2026-12-31T08:00:00Z');
 await m.firestore('reads',1,async()=>true);
 assert.equal(ledger.size,2);
 assert.equal(ledger.get('2026-12-31').reads,136);
});
test('no grant for unconfirmed receipts, over-limit charges or malformed durable state',async()=>{
 const m=new ResourceBudgetManager(cloud);
 m.attachFirestoreReservationStore(async()=>({}));
 await assert.rejects(m.firestore('reads',1,async()=>assert.fail()),{code:'FIRESTORE_LEDGER_INVALID'});
 for(const kind of Object.keys(applicationCaps)){
  assert.throws(()=>nextLedger(undefined,{...req,kind,amount:applicationCaps[kind]+1}),{code:'FIRESTORE_BUDGET'});
 }
 const current=nextLedger(undefined,req);
 assert.throws(()=>nextLedger({...current,writes:-1},req),{code:'FIRESTORE_LEDGER_INVALID'});
 const switched=nextLedger(current,{...req,applicationOnly:false,baseline:{reads:200,writes:100,deletes:5}});
 assert.equal(switched.reads,36);
 assert.equal(nextLedger(switched,req).readsBaseline,200);
 assert.throws(()=>nextLedger({...switched,readsBaseline:44990},req),{code:'FIRESTORE_BUDGET'});
});
