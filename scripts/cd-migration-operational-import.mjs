// Audit or create-only import of a reconciled operational archive; never activates production.
import {createHash,createDecipheriv,scryptSync} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2',root='projects/'+project+'/databases/(default)/documents',api='https://firestore.googleapis.com/v1/'+root;
const archive='aa8d392efb613825dd6b8135bd8c60cd76607768ead5aa95b6218fc33bb74ab7',hash=s=>createHash('sha256').update(s).digest('hex');
import {reconcile,requireImportable} from './cd-migration-reconcile.mjs';
import {executePlan,nextReservation,providerDay,measuredProviderBaseline} from './cd-migration-executor.mjs';
import {existingDocumentNames} from './cd-migration-firestore-preflight.mjs';
import {compileReceiptArchive,verifyReceiptArchive} from './cd-migration-receipt-offline.mjs';
import {pathToFileURL} from 'node:url';
export {reconcile};
function decode(fields){
 const value=v=>{
  if('nullValue' in v)return null;
  if('stringValue' in v)return v.stringValue;
  if('booleanValue' in v)return v.booleanValue;
  if('integerValue' in v){const n=Number(v.integerValue);if(!Number.isSafeInteger(n))throw Error('unsafe_integer');return n;}
  if('doubleValue' in v)return v.doubleValue;
  if('arrayValue' in v)return (v.arrayValue.values||[]).map(value);
  if('mapValue' in v)return decode(v.mapValue.fields||{});
  throw Error('unsupported_destination_type');
 };
 return Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[k,value(v)]));
}
const encodeBudget=data=>Object.fromEntries(Object.entries(data).map(([k,v])=>[k,typeof v==='string'?{stringValue:v}:{integerValue:String(v)}]));
async function main(){
 if(process.argv.includes('--self-test')){
  const {testMigrationReconciliation}=await import('./cd-migration-self-test.mjs');
  await testMigrationReconciliation();return;
 }
 const e=process.env,compactOnly=process.argv.includes('--audit-compact')||process.argv.includes('--audit-handoff'),audit=compactOnly||process.argv.includes('--audit'),importing=process.argv.includes('--import');
 if((!audit&&!importing)||audit&&importing||e.CD_MIGRATION_CAPTURE_AUTHORIZED!=='yes')throw Error('authorization_required');
 // A live archive can be audited, but cannot authorize a cutover or import.
 if(importing&&e.CD_MIGRATION_PAUSED!=='yes')throw Error('source_pause_required');
 if(importing)measuredProviderBaseline(e,providerDay());
 // Write mode is never the default, even if legacy authorization variables
 // happen to be present in the process environment.
 if(importing&&(e.DRY_RUN!=='false'||e.READ_ONLY!=='false'))throw Error('read_only_mode');
 if(!e.CD_MIGRATION_ARCHIVE_PASSWORD||!e.CD_MIGRATION_FIREBASE_API_KEY||!e.CD_MIGRATION_FIREBASE_EMAIL||!e.CD_MIGRATION_FIREBASE_PASSWORD)throw Error('credentials_missing');
 const req=(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(30000)});
 const auth=await req('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(e.CD_MIGRATION_FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e.CD_MIGRATION_FIREBASE_EMAIL,password:e.CD_MIGRATION_FIREBASE_PASSWORD,returnSecureToken:true})});
 if(!auth.ok)throw Error('auth_failed');const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));if(a.localId!==uid||claims.sub!==uid||claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project)throw Error('identity_mismatch');
 const headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'};let gets=0,writes=0;
 async function get(name,optional=false){gets++;const r=await req('https://firestore.googleapis.com/v1/'+name,{headers});if(optional&&r.status===404)return null;if(!r.ok)throw Error('get_http_'+r.status);return (await r.json()).fields;}
 async function readArchive(){
 const selectedArchive=e.CD_MIGRATION_OPERATIONAL_ARCHIVE||archive;
 if(!/^[a-f0-9]{64}$/.test(selectedArchive))throw Error('archive_id_invalid');
 const prefix=root+'/_migration_operational_archive/'+selectedArchive,meta=await get(prefix),n=Number(meta.parts?.integerValue);
 if(meta.digest?.stringValue!==selectedArchive||meta.status?.stringValue!=='preliminary_not_canonical'||!Number.isSafeInteger(n)||n<1||n>180)throw Error('archive_manifest_invalid');
 const parts=[];for(let i=0;i<n;i++){const p=await get(prefix+'-p'+i),s=p.payload?.stringValue;if(typeof s!=='string'||hash(s)!==p.checksum?.stringValue)throw Error('archive_part_invalid');parts.push(s);}
 const payload=parts.join('');if(hash(payload)!==selectedArchive)throw Error('archive_digest_invalid');
 const d=createDecipheriv('aes-256-gcm',scryptSync(e.CD_MIGRATION_ARCHIVE_PASSWORD,Buffer.from(meta.salt.stringValue,'hex'),32),Buffer.from(meta.iv.stringValue,'hex'));d.setAuthTag(Buffer.from(meta.tag.stringValue,'hex'));
 return JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(payload,'base64')),d.final()]),{maxOutputLength:80_000_000}));
 }
 if(compactOnly){
  const id='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
  const receipts=Number(e.CD_MIGRATION_COMPACT_OVERLAY_RECEIPTS);
  if(!e.CD_MIGRATION_COMPACT_OVERLAY_RECEIPTS||!Number.isSafeInteger(receipts)||receipts<0)throw Error('compact_source_metadata_required');
  const {recoverCompactCaixas,inspectLegacyBoxEnvelopes,compareLegacyDeletionProof}=await import('../server/compactCaixasRecovery.ts');
  const prefix=root+'/_migration_compact_caixas/'+id,manifest=decode(await get(prefix));
  if(manifest.digest!==id)throw Error('compact_manifest_mismatch');
  const kinds=new Map();
  const verified=await recoverCompactCaixas(manifest,async index=>{const part=decode(await get(prefix+'-p'+index));for(const r of JSON.parse(part.payload))kinds.set(r.row.id,r.kind);return part;},receipts);
  const archiveSnapshot=await readArchive();
  const changes=archiveSnapshot.hashes?.['upstash:caixas_base:confirmed_changes:v1']?.entries;
  if(!Array.isArray(changes))throw Error('legacy_box_journal_missing');
  const legacyEnvelopes=inspectLegacyBoxEnvelopes(verified.items,changes);
  if(process.argv.includes('--audit-handoff')){
   const {compileHandoff}=await import('./cd-migration-handoff-plan.mjs');
   const compiled=compileHandoff(archiveSnapshot,verified.items.filter(r=>kinds.get(r.id)==='base'),verified.items.filter(r=>kinds.get(r.id)==='overlay'),{baseRevision:manifest.baseRevision,baseCount:manifest.baseCount,overlayRevision:manifest.overlayRevision,overlayCount:manifest.overlayCount,overlayReceipts:receipts,frozenAt:archiveSnapshot.finished});
   const archived=compileReceiptArchive(compiled.records),p=archived.plan,counts={};for(const r of archived.records)counts[r.collection]=(counts[r.collection]||0)+1;
   console.log(JSON.stringify({status:'historical_handoff_plan_readonly_verified',summary:compiled.summary,counts,plannedWrites:p.totalWrites,planId:p.planId,firestoreGets:gets,firestoreWrites:0,redisCommands:0,authorityReady:false}));return;
  }
  let oldDeletionProof={requests:0,status:'not_requested'};
  if(process.argv.includes('--probe-old-deletions')){
   // Exactly one read of known control metadata, without a token or API key.
   // Denial is reported; never attempt alternate credentials or bypass rules.
   const oldProject='giga-wharf-3xfhk',oldDb='ai-studio-gestodeprodutivi-f82e1769-4593-4d66-9c93-c678cbafc099';
   const old=await req('https://firestore.googleapis.com/v1/projects/'+oldProject+'/databases/'+oldDb+'/documents/_cache_snapshots/deleted_caixas',{method:'GET'});
   oldDeletionProof={requests:1,status:'http_'+old.status};
   if(old.ok){
    const metadata=(await old.json()).fields,deleted=metadata?.ids?.arrayValue?.values?.map(v=>v.stringValue);
    if(!Array.isArray(deleted)||deleted.some(x=>typeof x!=='string'))throw Error('legacy_deletion_metadata_invalid');
    const {readFile}=await import('node:fs/promises');
    const historical=JSON.parse(await readFile(new URL('../data/snapshot_caixas_base.json',import.meta.url),'utf8'));
    if(!Array.isArray(historical))throw Error('historical_box_snapshot_invalid');
    const codes=changes.flatMap(([field,raw])=>{const record=JSON.parse(raw);return record&&!Object.hasOwn(record,'item')?[field]:[];});
    oldDeletionProof={...oldDeletionProof,...compareLegacyDeletionProof(codes,historical,deleted),metadataDigest:hash(JSON.stringify(metadata))};
   }
  }
  console.log(JSON.stringify({status:'compact_recovery_verified',legacyEnvelopes,oldDeletionProof,boxes:verified.items.length,base:verified.baseCount,overlay:verified.overlayCount,digest:verified.digest,parts:manifest.parts,firestoreGets:gets,firestoreWrites:0,redisCommands:0,productionActivated:false,authorityReady:false}));
  return;
 }
 let reservationDay;
 async function reserve({reads,writes}){
  const day=providerDay();if(reservationDay&&reservationDay!==day)throw Error('provider_day_changed');reservationDay=day;
  const {readsBaseline,writesBaseline}=measuredProviderBaseline(e,day);
  const budgetName=root+'/_migration_budgets/'+day;
  // A bounded optimistic transaction reserves quota once for all migration
  // executions on this project/day. A lost reservation response is never retried.
  const begin=await req(api+':beginTransaction',{method:'POST',headers,body:JSON.stringify({options:{readWrite:{}}})});
  if(!begin.ok)throw Error('budget_begin_failed');const {transaction}=await begin.json();if(typeof transaction!=='string')throw Error('budget_transaction_invalid');
  const read=await req(api+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:[budgetName],transaction})});
  if(!read.ok)throw Error('budget_read_failed');const docs=await read.json();if(!Array.isArray(docs)||docs.length!==1||!(docs[0].found||docs[0].missing))throw Error('budget_read_invalid');
  const previous=docs[0].found?decode(docs[0].found.fields):null;
  const next=nextReservation(previous,{reads:reads+4,writes:writes+1,readsBaseline,writesBaseline},day);
  const response=await req(api+':commit',{method:'POST',headers,body:JSON.stringify({transaction,writes:[{update:{name:budgetName,fields:encodeBudget(next)}}]})});
  if(!response.ok||(await response.json()).writeResults?.length!==1)throw Error('budget_commit_uncertain');
 }
 if(importing)await reserve({reads:186,writes:0});
 const snapshot=await readArchive();

 const result=reconcile(snapshot),{records,summary}=result;
 console.log(JSON.stringify({status:'reconciliation_report',...summary,sourceDigest:result.sourceDigest,sourceRevision:result.sourceRevision}));
 if(audit){console.log(JSON.stringify({status:'audit_only',firestoreGets:gets,firestoreWrites:0,redisCommands:0,productionActivated:false}));return;}
 requireImportable(result);
 // Explicit binding prevents importing a historical capture while operators keep
 // changing the source. The freeze and fresh capture remain a separate prerequisite.
 if(e.CD_MIGRATION_EXPECTED_SOURCE_DIGEST!==result.sourceDigest)throw Error('source_digest_not_approved');
 const compiled=compileReceiptArchive(records),p=compiled.plan;
 verifyReceiptArchive(compiled.records,records);

 const outcome=await executePlan(p,{
  reserve,decode,
  getReceipt:async name=>{const fields=await get(name,true);return fields?decode(fields):null;},
  commit:async body=>{writes+=body.writes.length;const r=await req(api+':commit',{method:'POST',headers,body:JSON.stringify(body)});if(!r.ok)throw Error('commit_failed');return r.json();},
  findExisting:async names=>{
   const r=await req(api+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:names})});
   if(!r.ok)throw Error('destination_preflight_failed');
   return existingDocumentNames(names,await r.json());
  },
  getDocuments:async names=>{const r=await req(api+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:names})});if(!r.ok)throw Error('verification_failed');const docs=await r.json();if(!Array.isArray(docs)||docs.some(d=>!d.found))throw Error('destination_incomplete');return docs.map(d=>d.found);}
 });
 if(!outcome.complete||outcome.verified!==p.documents||outcome.reusedVerification)throw Error('import_readback_incomplete');
 // executePlan compared every remote document exactly to this verified plan.
 const receiptVerification=verifyReceiptArchive(compiled.records,records);
 console.log(JSON.stringify({status:'reconciled_records_verified_not_activated',...outcome,summary,receiptVerification,firestoreWriteAttempts:writes,redisCommands:0,productionActivated:false,planId:p.planId}));

}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{const m=String(e?.message||'');console.error(/^[a-z_]+(?:\d+)?$/.test(m)?m:'import_failed');process.exitCode=1;});
