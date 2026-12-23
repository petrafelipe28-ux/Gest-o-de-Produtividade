// Bounded create-only executor. Authority, runtime flags and Redis are never changed here.
import {stable} from './cd-migration-reconcile.mjs';
export function providerDay(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;
}
export function measuredProviderBaseline(env,day,now=Date.now()){
 if(env.CD_MIGRATION_FIRESTORE_BASELINE_PROJECT!=='cd-produtividade'||env.CD_MIGRATION_FIRESTORE_BASELINE_DAY!==day)throw Error('provider_baseline_required');
 const at=env.CD_MIGRATION_FIRESTORE_BASELINE_AT||'';
 if(!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(at))throw Error('provider_baseline_required');
 const timestamp=Date.parse(at),age=now-timestamp;
 if(!Number.isFinite(timestamp)||age < -30_000||age>300_000||providerDay(new Date(timestamp))!==day)throw Error('provider_baseline_stale');
 const count=value=>typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):null;
 const readsBaseline=count(env.CD_MIGRATION_FIRESTORE_READS_BASELINE),writesBaseline=count(env.CD_MIGRATION_FIRESTORE_WRITES_BASELINE),deletesBaseline=count(env.CD_MIGRATION_FIRESTORE_DELETES_BASELINE);
 if(readsBaseline===null||writesBaseline===null||deletesBaseline===null)throw Error('provider_baseline_required');
 return {readsBaseline,writesBaseline,deletesBaseline,measuredAt:new Date(timestamp).toISOString()};
}
export function nextReservation(old,{reads,writes,readsBaseline,writesBaseline},day){
 for(const n of [reads,writes,readsBaseline,writesBaseline])if(!Number.isSafeInteger(n)||n<0)throw Error('budget_invalid');
 if(old&&(old.day!==day||old.readsBaseline!==readsBaseline||old.writesBaseline!==writesBaseline||!Number.isSafeInteger(old.reads)||!Number.isSafeInteger(old.writes)||old.reads<0||old.writes<0))throw Error('budget_baseline_conflict');
 const next={day,readsBaseline,writesBaseline,reads:(old?.reads||0)+reads,writes:(old?.writes||0)+writes};
 // Dedicated migration cap plus an untouched operational reserve. Baselines are
 // explicit provider figures, not an invented claim about account-wide usage.
 if(next.reads>30000||next.writes>10000||readsBaseline+next.reads>45000||writesBaseline+next.writes>15000)throw Error('migration_budget_exhausted');
 return next;
}
function validReceipt(receipt,batch,plan){
 return receipt?.planId===plan.planId&&receipt.index===batch.index&&receipt.checksum===batch.checksum&&receipt.count===batch.documents;
}
export function validatePlanIntegrity(plan){
 if(!plan||typeof plan.planId!=='string'||!plan.planId||!Array.isArray(plan.batches))throw Error('plan_invalid');
 const names=new Set(),indexes=new Set();
 for(const b of plan.batches){
  if(!Number.isSafeInteger(b.index)||b.index<0||indexes.has(b.index)||!Number.isSafeInteger(b.documents)||b.documents<1||
    !Number.isSafeInteger(b.chargedWrites)||b.chargedWrites!==b.documents+1||
    !b.body||!Array.isArray(b.body.writes)||b.body.writes.length!==b.chargedWrites)throw Error('plan_invalid');
  indexes.add(b.index);
  const receipt=b.body.writes.at(-1);
  if(!receipt?.update?.name||!receipt.update.name.includes('/_migration_receipts/'))throw Error('plan_receipt_invalid');
  for(const w of b.body.writes){
   const name=w?.update?.name;
   if(typeof name!=='string'||!name||names.has(name))throw Error('plan_duplicate_document');
   names.add(name);
   if(w.currentDocument?.exists!==false)throw Error('plan_not_create_only');
  }
 }
 return {batches:plan.batches.length,documents:names.size};
}
export async function executePlan(plan,io){
 // Fail before reserving quota or touching Firestore: malformed plans may
 // otherwise partially commit before a later duplicate ID is discovered.
 validatePlanIntegrity(plan);
 let resumed=0,committed=0,verified=0;
 // Read every batch receipt before writing. Existing completed batches can
 // be resumed; a fresh plan must not collide with operational identities.
 const known=new Map();
 for(const b of plan.batches){
  const name=b.body.writes.at(-1).update.name;
  await io.reserve({reads:4,writes:0});
  const prior=await io.getReceipt(name);
  if(prior&&!validReceipt(prior,b,plan))throw Error('receipt_conflict');
  known.set(b.index,prior);
 }
 // Preflight critical IDs on UNCOMMITTED batches. This is a sentinel check;
 // create-only preconditions still protect every document atomically.
 const critical=new Set(['supervisores','separadores','config']);
 const names=new Set();
 for(const b of plan.batches){
  if(known.get(b.index))continue;
  for(const w of b.body.writes.slice(0,-1)){
   const name=w.update.name,parts=name.split('/');
   if(critical.has(parts.at(-2)))names.add(name);
  }
 }
 for(const name of names){
  await io.reserve({reads:4,writes:0});
  if(await io.getReceipt(name))throw Error('destination_preoccupied');
 }
 for(const b of plan.batches){
  const name=b.body.writes.at(-1).update.name;
  const old=known.get(b.index);
  if(old){resumed+=b.documents;continue;}
  // Reserve durably BEFORE sending any business write. Never refund a timeout.
  await io.reserve({reads:4,writes:b.chargedWrites});
  let uncertain=false;
  try{
   const response=await io.commit(b.body);
   uncertain=response?.writeResults?.length!==b.chargedWrites;
  }catch{uncertain=true;}
  if(uncertain){
   const found=await io.getReceipt(name);
   if(!validReceipt(found,b,plan))throw Error('commit_uncertain');
  }
  committed+=b.documents;
 }
 // Receipts attest atomic writes. Read back every destination value as an
 // independent content check; no partial verification is reported as complete.
 const writes=plan.batches.flatMap(b=>b.body.writes.slice(0,-1));
 for(let offset=0;offset<writes.length;offset+=100){
  const group=writes.slice(offset,offset+100);
  await io.reserve({reads:group.length+4,writes:0});
  const returned=await io.getDocuments(group.map(w=>w.update.name));
  if(!Array.isArray(returned)||returned.length!==group.length)throw Error('destination_incomplete');
  const byName=new Map();
  for(const doc of returned){if(!doc?.name||byName.has(doc.name))throw Error('destination_duplicate');byName.set(doc.name,doc);}
  for(const w of group){const doc=byName.get(w.update.name);if(!doc||stable(io.decode(doc.fields))!==stable(io.decode(w.update.fields)))throw Error('destination_content_mismatch');verified++;}
 }
 return {committed,resumed,verified,documents:writes.length,authorityReady:false};
}
