// Offline rehearsal only. Never connects to Redis or Firestore and never
// serializes the source records, business identifiers or simulated documents.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {reconcile,requireImportable} from './cd-migration-reconcile.mjs';
import {plan} from './cd-migration-batch-plan.mjs';
import {executePlan} from './cd-migration-executor.mjs';
import {decryptRawSnapshot} from './cd-migration-raw-envelope.mjs';
import {verifySnapshotProof} from './cd-migration-snapshot-proof.mjs';

const error=code=>Object.assign(Error(code),{code});
function normalizeSnapshot(snapshot){
 if(snapshot?.version!==1||snapshot.status!=='raw-unreconciled')return snapshot;
 if(!snapshot.strings||!snapshot.partitions||!snapshot.hashes||Array.isArray(snapshot.hashes))throw error('raw_capture_invalid');
 if(snapshot.integrity)verifySnapshotProof(snapshot);
 const hashes=Object.create(null);
 for(const [key,value] of Object.entries(snapshot.hashes)){
  if(!value||typeof value!=='object'||Array.isArray(value))throw error('raw_capture_invalid');
  hashes[key]={entries:Object.entries(value),evidence:'captured_unverified',capturedRevision:value.__revision??null};
 }
 return {format:'raw-forensic-v1',summary:{missing:Array.isArray(snapshot.missing)?snapshot.missing:[]},strings:snapshot.strings,partitions:snapshot.partitions,hashes};
}
const safeSummary=s=>({
 historical:s.historical,journalRows:s.journalRows,removed:s.removed,
 conflictIds:s.conflictIds,invalid:s.invalid,invalidProvisional:s.invalidProvisional,
 invalidReceipts:s.invalidReceipts,timeConflicts:s.timeConflicts,
 confirmed:s.eligibleConfirmed,provisional:s.provisional,receipts:s.receipts,
 operationTimes:s.operationTimes,excludedIntervalFields:s.excludedIntervalFields,
 missingSourceKeys:s.missingSourceKeys,forensic:s.forensic,
 confirmedChanges:{...s.confirmedChanges}
});

/** In-memory implementation of the existing Firestore REST executor port. */
function simulatedFirestore(){
 const docs=new Map();let commits=0;
 return {
  docs,get commits(){return commits;},decode:fields=>fields,
  reserve:async()=>{},
  getReceipt:async name=>{
   const f=docs.get(name)?.fields;if(!f)return null;
   return {planId:f.planId.stringValue,index:Number(f.index.integerValue),checksum:f.checksum.stringValue,count:Number(f.count.integerValue)};
  },
  findExisting:async names=>names.filter(name=>docs.has(name)),
  commit:async body=>{
   if(!Array.isArray(body?.writes)||body.writes.some(w=>!w?.update?.name||w.currentDocument?.exists!==false||docs.has(w.update.name)))throw error('simulation_precondition_failed');
   const names=body.writes.map(w=>w.update.name);
   if(new Set(names).size!==names.length)throw error('simulation_duplicate_destination');
   for(const w of body.writes)docs.set(w.update.name,structuredClone(w.update));
   commits++;return {writeResults:body.writes.map(()=>({}))};
  },
  getDocuments:async names=>names.map(name=>docs.get(name))
 };
}

export async function rehearseMigration(snapshot,{maxNewWrites=10000,maxWindows=100}={}){
 if(!Number.isSafeInteger(maxNewWrites)||maxNewWrites<1||!Number.isSafeInteger(maxWindows)||maxWindows<1||maxWindows>10000)throw error('invalid_window');
 const result=reconcile(normalizeSnapshot(snapshot)),summary=safeSummary(result.summary);
 const report={mode:'offline_dry_run',scope:'reconciled_operational_records_only',sourceCompletenessVerified:false,readOnly:true,networkRequests:0,productionWrites:0,authorityReady:false,summary};
 try{requireImportable(result);}catch(e){
  if(e?.message==='reconciliation_blocked'||e?.message==='forensic_snapshot_not_importable')return {...report,status:'blocked',reason:e.message};
  throw e;
 }
 // The existing reconcile() reports these fields but only compileHandoff()
 // maps them into config/intervalos_excluidos. Do not simulate this smaller
 // plan as complete when it would omit known exclusions.
 if(summary.excludedIntervalFields>0)return {...report,status:'blocked',reason:'excluded_intervals_require_handoff'};
 const p=plan(result.records),io=simulatedFirestore();
 let outcome,windows=0;
 while(windows<maxWindows){
  outcome=await executePlan(p,io,{maxNewWrites});windows++;
  if(outcome.complete)break;
  // A batch that cannot fit this window would otherwise make no progress.
  if(outcome.newWrites===0)break;
 }
 const collections=Object.create(null);
 for(const record of result.records)collections[record.collection]=(collections[record.collection]||0)+1;
 if(!outcome.complete)return {...report,status:'incomplete',collections,documents:p.documents,batches:p.batches.length,windows,commits:io.commits,nextBatch:outcome.nextBatch};
 const commits=io.commits,replay=await executePlan(p,io,{maxNewWrites});
 if(!replay.complete||replay.resumed!==p.documents||io.commits!==commits||replay.verified!==p.documents)throw error('simulation_replay_invalid');
 return {...report,status:'simulated_and_verified',collections,documents:p.documents,batches:p.batches.length,
  plannedWrites:p.totalWrites,windows,simulatedCommits:commits,verified:outcome.verified,replayed:replay.resumed};
}

async function main(args,env){
 let snapshot;
 if(args.length===1&&args[0]==='--synthetic'){
  const {migrationFixture}=await import('./cd-migration-self-test.mjs');snapshot=migrationFixture().snapshot;
 }else if(args.length===2&&args[0]==='--archive'){
  if(!env.CD_MIGRATION_ARCHIVE_PASSWORD)throw error('archive_password_required');
  let archive;try{archive=JSON.parse(await readFile(args[1],'utf8'));snapshot=decryptRawSnapshot(archive,env.CD_MIGRATION_ARCHIVE_PASSWORD);}catch{throw error('archive_unreadable_or_invalid');}
 }else throw error('usage');
 const result=await rehearseMigration(snapshot);
 console.log(JSON.stringify(result));
 if(result.status!=='simulated_and_verified')process.exitCode=2;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main(process.argv.slice(2),process.env).catch(e=>{
  const allow=new Set(['usage','archive_password_required','archive_unreadable_or_invalid','invalid_window','simulation_precondition_failed','simulation_duplicate_destination','simulation_replay_invalid']);
  console.error(allow.has(e?.code)?e.code:'rehearsal_failed');process.exitCode=1;
 });
}
