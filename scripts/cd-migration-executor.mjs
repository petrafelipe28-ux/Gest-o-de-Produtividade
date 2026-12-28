// Bounded create-only executor. Authority, runtime flags and Redis are never changed here.
import {stable,digest} from './cd-migration-reconcile.mjs';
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
 if(old&&(old.day!==day||!Number.isSafeInteger(old.readsBaseline)||old.readsBaseline<0||!Number.isSafeInteger(old.writesBaseline)||old.writesBaseline<0||!Number.isSafeInteger(old.reads)||!Number.isSafeInteger(old.writes)||old.reads<0||old.writes<0))throw Error('budget_baseline_conflict');
 const next={...old,day,readsBaseline:Math.max(old?.readsBaseline??0,readsBaseline),writesBaseline:Math.max(old?.writesBaseline??0,writesBaseline),reads:(old?.reads||0)+reads,writes:(old?.writes||0)+writes};
 // Dedicated migration cap plus an untouched operational reserve. Baselines are
 // explicit provider figures, not an invented claim about account-wide usage.
 if(next.reads>30000||next.writes>10000||next.readsBaseline+next.reads>45000||next.writesBaseline+next.writes>15000)throw Error('migration_budget_exhausted');
 return next;
}
function validReceipt(receipt,batch,plan){
 return receipt?.planId===plan.planId&&receipt.index===batch.index&&receipt.checksum===batch.checksum&&receipt.count===batch.documents;
}
export async function executePlan(plan,io,options={}){
 const maxNewWrites=options.maxNewWrites??Number.MAX_SAFE_INTEGER;
 if(!Number.isSafeInteger(maxNewWrites)||maxNewWrites<1)throw Error('migration_window_invalid');
 const verificationCheckpoints=options.verificationCheckpoints===true;
 const maxVerificationReads=options.maxVerificationReads??Number.MAX_SAFE_INTEGER;
 if(!Number.isSafeInteger(maxVerificationReads)||maxVerificationReads<100)throw Error('verification_window_invalid');
 let resumed=0,committed=0,verified=0,newWrites=0,verificationReads=0,reusedVerification=0;
 // Check every checkpoint before any business commit. Otherwise a conflicting
 // receipt in a later batch could be discovered only after earlier writes.
 const existingReceipts=new Map();
 for(const b of plan.batches){
  const name=b.body.writes.at(-1).update.name;
  await io.reserve({reads:4,writes:0});
  const old=await io.getReceipt(name);
  if(old&&!validReceipt(old,b,plan))throw Error('receipt_conflict');
  existingReceipts.set(b.index,old);
 }
 // Optional transport check for all uncommitted destinations. The create-only
 // preconditions remain mandatory because another writer can race this check.
 if(typeof io.findExisting==='function'){
  const names=plan.batches.filter(b=>!existingReceipts.get(b.index)).flatMap(b=>b.body.writes.slice(0,-1).map(w=>w.update.name));
  for(let offset=0;offset<names.length;offset+=100){
   const group=names.slice(offset,offset+100);
   await io.reserve({reads:group.length+4,writes:0});
   const found=await io.findExisting(group);
   if(!Array.isArray(found)||found.some(name=>typeof name!=='string'||!group.includes(name))||new Set(found).size!==found.length)throw Error('destination_preflight_invalid');
   if(found.length)throw Error('destination_preoccupied');
  }
 }
 for(const b of plan.batches){
  const name=b.body.writes.at(-1).update.name;
  const old=existingReceipts.get(b.index);
  if(old){if(!validReceipt(old,b,plan))throw Error('receipt_conflict');resumed+=b.documents;continue;}
  // Stop at the batch boundary; only a fully verified plan can be finalized.
  if(newWrites+b.chargedWrites>maxNewWrites)return {resumed,committed,verified,documents:plan.documents,newWrites,complete:false,nextBatch:b.index,authorityReady:false};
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
  newWrites+=b.chargedWrites;
 }
 // Receipts attest atomic writes. Read back every destination value as an
 // independent content check; no partial verification is reported as complete.
 const writes=plan.batches.flatMap(b=>b.body.writes.slice(0,-1));
 for(let offset=0;offset<writes.length;offset+=100){
  const group=writes.slice(offset,offset+100);
  let receiptName,proof;
  if(verificationCheckpoints){
   const batchReceipt=plan.batches[0].body.writes.at(-1).update.name;
   receiptName=batchReceipt.slice(0,batchReceipt.lastIndexOf('/')+1)+'verify-'+plan.planId+'-'+offset;
   proof={planId:plan.planId,offset,count:group.length,checksum:digest(JSON.stringify(group))};
   await io.reserve({reads:4,writes:0});
   const old=await io.getReceipt(receiptName);
   if(old){if(stable(old)!==stable(proof))throw Error('verification_receipt_conflict');verified+=group.length;reusedVerification+=group.length;continue;}
   if(verificationReads+group.length>maxVerificationReads||newWrites+1>maxNewWrites)return {resumed,committed,verified,documents:writes.length,newWrites,reusedVerification,complete:false,nextVerificationOffset:offset,authorityReady:false};
  }
  await io.reserve({reads:group.length+4,writes:0});
  const returned=await io.getDocuments(group.map(w=>w.update.name));
  if(!Array.isArray(returned)||returned.length!==group.length)throw Error('destination_incomplete');
  const byName=new Map();
  for(const doc of returned){if(!doc?.name||byName.has(doc.name))throw Error('destination_duplicate');byName.set(doc.name,doc);}
  for(const w of group){const doc=byName.get(w.update.name);if(!doc||stable(io.decode(doc.fields))!==stable(io.decode(w.update.fields)))throw Error('destination_content_mismatch');verified++;}
  if(verificationCheckpoints){
   verificationReads+=group.length;
   const fields={planId:{stringValue:proof.planId},offset:{integerValue:String(proof.offset)},count:{integerValue:String(proof.count)},checksum:{stringValue:proof.checksum}};
   await io.reserve({reads:4,writes:1});
   let uncertain=false;
   try{const result=await io.commit({writes:[{update:{name:receiptName,fields},currentDocument:{exists:false}}]});uncertain=result?.writeResults?.length!==1;}catch{uncertain=true;}
   if(uncertain){const saved=await io.getReceipt(receiptName);if(stable(saved)!==stable(proof))throw Error('verification_commit_uncertain');}
   newWrites++;
  }
 }
 return {committed,resumed,verified,documents:writes.length,newWrites,reusedVerification,complete:true,authorityReady:false};
}
