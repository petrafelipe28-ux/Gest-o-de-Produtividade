// Explicit final handoff. Real source must be in verified Render maintenance.
// All operational writes are create-only, quota-reserved and read back in full.
import {isAbsolute} from 'node:path';
import {loadOrCreateFinalCheckpoint} from './cd-migration-final-checkpoint.mjs';
import {compileHandoff} from './cd-migration-handoff-plan.mjs';
import {compileReceiptArchive,verifyReceiptArchive} from './cd-migration-receipt-offline.mjs';
import {executePlan,nextReservation,providerDay,measuredProviderBaseline} from './cd-migration-executor.mjs';
import {existingDocumentNames} from './cd-migration-firestore-preflight.mjs';
import {stable,digest} from './cd-migration-reconcile.mjs';
const project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2',root=`projects/${project}/databases/(default)/documents`,api='https://firestore.googleapis.com/v1/'+root,source='https://sensible-drake-283529.upstash.io';
export function decode(fields){const v=x=>{if('nullValue'in x)return null;if('stringValue'in x)return x.stringValue;if('integerValue'in x){const n=Number(x.integerValue);if(!Number.isSafeInteger(n))throw Error('unsafe_integer');return n;}if('doubleValue'in x)return x.doubleValue;if('booleanValue'in x)return x.booleanValue;if('arrayValue'in x)return(x.arrayValue.values||[]).map(v);if('mapValue'in x)return decode(x.mapValue.fields||{});throw Error('unsupported_type');};return Object.fromEntries(Object.entries(fields||{}).map(([k,x])=>[k,v(x)]));}
export function encode(o){const v=x=>x===null?{nullValue:null}:typeof x==='string'?{stringValue:x}:typeof x==='boolean'?{booleanValue:x}:typeof x==='number'&&Number.isFinite(x)?Number.isSafeInteger(x)?{integerValue:String(x)}:{doubleValue:x}:Array.isArray(x)?{arrayValue:{values:x.map(v)}}:x&&typeof x==='object'?{mapValue:{fields:encode(x)}}:(()=>{throw Error('unsupported_value');})();return Object.fromEntries(Object.entries(o).map(([k,x])=>[k,v(x)]));}
/** The authority record must never be published after a partial daily window,
 * an omitted readback or a result belonging to another plan. */
export function assertFinalizationComplete(outcome,plannedDocuments){
 if(!Number.isSafeInteger(plannedDocuments)||plannedDocuments<1||outcome?.complete!==true||outcome.documents!==plannedDocuments||outcome.verified!==plannedDocuments||!Number.isSafeInteger(outcome.committed)||outcome.committed<0||!Number.isSafeInteger(outcome.resumed)||outcome.resumed<0||outcome.committed+outcome.resumed!==plannedDocuments)throw Error('finalization_incomplete');
 if(outcome.reusedVerification>0)throw Error('destination_stability_unverified');
}
/** An archived queue is not a migrated, dispatchable queue or an ACK ledger. */
export function assertSharePointSourceSafe(snapshot){
 for(const key of ['sharepoint:pedidos:outbox:v1','sharepoint:pedidos:ack:v1']){
  const entries=snapshot?.hashes?.[key]?.entries;
  if(!Array.isArray(entries))throw Error('sharepoint_source_state_unverified');
  if(entries.length)throw Error('sharepoint_pending_migration_required');
 }
}
/** Full scope imports the live Redis overlay, which the owner excluded. */
export function assertAuthorizedBoxScope(scope){
 if(scope==='full')throw Error('current_overlay_excluded_from_scope');
 if(scope!=='empty-authorized')throw Error('migration_scope_or_destination_not_confirmed');
}
export async function createOrVerifyArchiveDocument(name,value,{get,commit}){
 const matches=doc=>doc&&stable(decode(doc.fields))===stable(value);
 let prior=await get(name,true);if(prior){if(!matches(prior))throw Error('archive_existing_conflict');return;}
 try{const result=await commit({writes:[{update:{name,fields:encode(value)},currentDocument:{exists:false}}]});if(result.writeResults?.length!==1)throw Error('archive_commit_uncertain');}
 catch{prior=await get(name,true);if(!matches(prior))throw Error('archive_commit_uncertain');}
}
async function main(){
 const e=process.env,execute=process.argv.includes('--execute');if(!execute||e.CD_MIGRATION_CAPTURE_AUTHORIZED!=='yes'||e.CD_MIGRATION_PAUSED!=='yes'||!/^\d{4}-\d\d-\d\dT/.test(e.CD_MIGRATION_FREEZE_AT||'')||!Number.isFinite(Date.parse(e.CD_MIGRATION_FREEZE_AT))||!/^[a-f0-9]{40}$/.test(e.CD_MIGRATION_EXPECTED_COMMIT||''))throw Error('verified_maintenance_authorization_required');
 if(e.DRY_RUN!=='false'||e.READ_ONLY!=='false')throw Error('read_only_mode');
 const boxesScope=e.CD_MIGRATION_BOX_SCOPE;
 assertAuthorizedBoxScope(boxesScope);
 if(e.CD_MIGRATION_DESTINATION_EXCLUSIVE!=='yes')throw Error('migration_scope_or_destination_not_confirmed');
 for(const key of ['READ_ONLY_TOKEN','ARCHIVE_PASSWORD','FIREBASE_API_KEY','FIREBASE_EMAIL','FIREBASE_PASSWORD'])if(!e['CD_MIGRATION_'+key])throw Error('credentials_missing');
 if(!isAbsolute(e.CD_MIGRATION_FINAL_CHECKPOINT||'')||e.CD_MIGRATION_ARCHIVE_PASSWORD.length<24)throw Error('final_checkpoint_config_invalid');
 const request=(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000)});let redisCommands=0,gets=0,writeAttempts=0;let headers;
 async function maintenance(){const r=await request('https://gestao-produtividade-cd.onrender.com/api/ready');if(!r.ok)throw Error('maintenance_not_ready');const b=await r.json();if(b.status!=='ready'||b.redisPrimary!==true||b.maintenance!==true||b.commit!==e.CD_MIGRATION_EXPECTED_COMMIT)throw Error('maintenance_not_verified');}
 await maintenance();
 const auth=await request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(e.CD_MIGRATION_FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e.CD_MIGRATION_FIREBASE_EMAIL,password:e.CD_MIGRATION_FIREBASE_PASSWORD,returnSecureToken:true})});if(!auth.ok)throw Error('auth_failed');const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));if(a.localId!==uid||claims.sub!==uid||claims.aud!==project)throw Error('identity_mismatch');headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'};
 async function read(...cmd){if(++redisCommands>500||!['GET','HSCAN','HLEN','HMGET','TYPE'].includes(cmd[0]))throw Error('redis_cap_or_command');const r=await request(source,{method:'POST',headers:{Authorization:'Bearer '+e.CD_MIGRATION_READ_ONLY_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(cmd)});if(!r.ok)throw Error('redis_http_'+r.status);const b=await r.json();if(b.error||!Object.hasOwn(b,'result'))throw Error('redis_read_failed');return b.result;}
 async function get(name,optional=false){gets++;const r=await request('https://firestore.googleapis.com/v1/'+name,{headers});if(optional&&r.status===404)return null;if(!r.ok)throw Error('get_http_'+r.status);return r.json();}
 async function commit(body){writeAttempts+=body.writes.length;const r=await request(api+':commit',{method:'POST',headers,body:JSON.stringify(body)});if(!r.ok)throw Error('commit_http_'+r.status);return r.json();}
 const day=providerDay();measuredProviderBaseline(e,day);let reserved;
 async function reserve({reads,writes}){
  if(providerDay()!==day)throw Error('provider_day_changed');const {readsBaseline,writesBaseline}=measuredProviderBaseline(e,day);const name=root+'/_migration_budgets/'+day;
  const b=await request(api+':beginTransaction',{method:'POST',headers,body:JSON.stringify({options:{readWrite:{}}})});if(!b.ok)throw Error('budget_begin_failed');const {transaction}=await b.json();if(!transaction)throw Error('budget_transaction_missing');
  const r=await request(api+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:[name],transaction})});if(!r.ok)throw Error('budget_read_failed');const list=await r.json();if(!Array.isArray(list)||list.length!==1||!(list[0].found||list[0].missing))throw Error('budget_read_invalid');
  reserved=nextReservation(list[0].found?decode(list[0].found.fields):null,{reads:reads+4,writes:writes+1,readsBaseline,writesBaseline},day);
  const result=await commit({transaction,writes:[{update:{name,fields:encode(reserved)}}]});if(result.writeResults?.length!==1)throw Error('budget_commit_uncertain');
 }
 // Accounted conservative ceilings, not provider metrics. Operational reserve untouched.
 await reserve({reads:1000,writes:100});
 async function meta(){
  const base=await read('HMGET','base:caixas:v2','__revision','__count'),overlay=await read('HMGET','base:caixas:redis_primary:v1','__revision','__count','__source_revision','__receipts'),journal=await read('HMGET','upstash:lancamentos:contingencia:v1','__revision');
  if(!base[0]||!overlay[0]||overlay[2]!==base[0]||![base[1],overlay[1],overlay[3]].every(n=>/^\d+$/.test(n||''))||!journal[0])throw Error('source_metadata_invalid');
  return {baseRevision:base[0],baseCount:Number(base[1]),overlayRevision:overlay[0],overlayCount:Number(overlay[1]),overlayReceipts:Number(overlay[3]),journalRevision:journal[0],frozenAt:e.CD_MIGRATION_FREEZE_AT};
 }
 const before=await meta(),snapshot={format:'operational-preliminary-v1',started:e.CD_MIGRATION_FREEZE_AT,finished:e.CD_MIGRATION_FREEZE_AT,issues:[],strings:{},partitions:{},hashes:{},summary:{changed:[],missing:[]}};
 const strings=['upstash:supervisores','upstash:separadores','upstash:tempos_ociosos','upstash:tempos_operacao','upstash:config_tempos_operacao','upstash:reinicios_produtividade','upstash:metricas_controle','upstash:last_sync','upstash:lancamentos:dirty:v1','upstash:lancamentos:months:v1','upstash:lancamentos','upstash:produtos','caixas:importacao:pendentes:20261203'];
 for(const key of strings){const raw=await read('GET',key);if(raw===null)snapshot.summary.missing.push(key);else snapshot.strings[key]=raw;}
 const m=JSON.parse(snapshot.strings['upstash:lancamentos:months:v1']);if(m.version!==1||!Array.isArray(m.parts)||m.parts.length>36)throw Error('manifest_invalid');
 for(const p of m.parts){if(!new RegExp('^upstash:lancamentos:month:'+p.month+':[a-f0-9]{64}$').test(p.key))throw Error('partition_path_invalid');snapshot.partitions[p.key]=await read('GET',p.key);}
 async function scan(key){
  const pre=await read('HMGET',key,'__revision','__count'),n=Number(await read('HLEN',key)),rows=new Map();let cursor='0';do{const p=await read('HSCAN',key,cursor,'COUNT','1024');if(!Array.isArray(p)||!Array.isArray(p[1])||p[1].length%2||!/^\d+$/.test(String(p[0])))throw Error('scan_invalid');cursor=String(p[0]);for(let i=0;i<p[1].length;i+=2){if(rows.has(p[1][i])&&rows.get(p[1][i])!==p[1][i+1])throw Error('source_scan_changed');rows.set(p[1][i],p[1][i+1]);}}while(cursor!=='0');
  const post=await read('HMGET',key,'__revision','__count'),after=Number(await read('HLEN',key));if(n!==after||n!==rows.size||stable(pre)!==stable(post))throw Error('source_scan_changed');return {entries:[...rows].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0),pre,post,countBefore:n,countAfter:after,revisionPresent:!!pre[0]};
 }
 for(const key of ['upstash:lancamentos:contingencia:v1','upstash:caixas_base:confirmed_changes:v1','upstash:recovery:unconfirmed-scans:v1','cd:produtividade:intervalos-excluidos:v1','sharepoint:pedidos:outbox:v1','sharepoint:pedidos:ack:v1']){if(boxesScope==='empty-authorized'&&key==='upstash:caixas_base:confirmed_changes:v1'){snapshot.summary.omittedHistoricalBoxChanges=true;continue;}const type=await read('TYPE',key);if(type==='none'){snapshot.summary.missing.push(key);continue;}if(type!=='hash')throw Error('source_hash_type');snapshot.hashes[key]=await scan(key);}
 let base,overlay;
 if(boxesScope==='full'){
  base=await scan('base:caixas:v2');overlay=await scan('base:caixas:redis_primary:v1');snapshot.hashes['base:caixas:v2']=base;snapshot.hashes['base:caixas:redis_primary:v1']=overlay;
  if(base.countBefore!==before.baseCount+2||overlay.countBefore!==before.overlayCount+before.overlayReceipts+4)throw Error('box_hash_size_invalid');
 }else snapshot.summary.omittedHistoricalBoxHashes=true;
 const boxes=(x,kind)=>x.entries.filter(([key])=>key.startsWith('box:')).map(([key,raw])=>{const row=JSON.parse(raw);if(key!=='box:'+(kind==='base'?row.id:row.caixa))throw Error('box_field_invalid');return row;});
 const separators=JSON.parse(snapshot.strings['upstash:separadores']),operators=new Set(separators.map(s=>s.id));
 for(const raw of Object.values(snapshot.partitions))for(const row of JSON.parse(raw))operators.add(row.separador_id);
 for(const operatorId of operators){if(typeof operatorId!=='string'||!operatorId||operatorId.length>150)throw Error('operator_invalid');for(const prefix of ['operador:estado_atividade:','operador:last_bip:']){const key=prefix+operatorId,raw=await read('GET',key);if(raw!==null)snapshot.strings[key]=raw;}}
 for(const [key,raw] of Object.entries(snapshot.strings))if(await read('GET',key)!==raw)throw Error('source_string_changed');
 if(stable(before)!==stable(await meta()))throw Error('source_changed');await maintenance();
 assertSharePointSourceSafe(snapshot);
 const selection={...before,boxesScope,omitHistoricalBoxes:boxesScope==='empty-authorized'};
 const result=compileHandoff(snapshot,base?boxes(base,'base'):[],overlay?boxes(overlay,'overlay'):[],selection);
 if(before.journalRevision!==result.source.journalRevision)throw Error('journal_revision_changed');
 if(snapshot.strings['upstash:produtos'])for(const row of JSON.parse(snapshot.strings['upstash:produtos'])){if(!row.id)throw Error('product_invalid');result.records.push({collection:'produtos',id:row.id,data:row});}
 console.log(JSON.stringify({status:'frozen_source_compiled',...result.summary,sourceDigest:result.result.sourceDigest,sourceRevision:before.journalRevision,redisCommands}));
 const compiled=compileReceiptArchive(result.records),p=compiled.plan;
 verifyReceiptArchive(compiled.records,result.records);
 // Preserve the complete raw source, including legacy audit and queue bytes,
 // encrypted with the existing archive secret. Never log or attach plaintext.
 const checkpoint=await loadOrCreateFinalCheckpoint(e.CD_MIGRATION_FINAL_CHECKPOINT,e.CD_MIGRATION_ARCHIVE_PASSWORD,snapshot,p.planId,selection);
 const {payload,archiveId,salt,iv,tag}=checkpoint,chunks=payload.match(/.{1,300000}/g)||[];
 if(chunks.length<1||chunks.length>90)throw Error('archive_limit');
 for(let i=0;i<chunks.length;i++)await createOrVerifyArchiveDocument(root+'/_migration_operational_archive/'+archiveId+'-p'+i,{payload:chunks[i],checksum:digest(chunks[i]),index:i},{get,commit});
 await createOrVerifyArchiveDocument(root+'/_migration_operational_archive/'+archiveId,{format:snapshot.format,status:'final_frozen_source',digest:archiveId,sourceDigest:checkpoint.sourceDigest,salt,iv,tag,parts:chunks.length,capturedAt:before.frozenAt},{get,commit});
 const recovered=[];for(let i=0;i<chunks.length;i++){const saved=decode((await get(root+'/_migration_operational_archive/'+archiveId+'-p'+i)).fields);if(saved.payload!==chunks[i]||saved.checksum!==digest(saved.payload))throw Error('archive_readback_failed');recovered.push(saved.payload);}
 if(recovered.join('')!==payload)throw Error('archive_readback_failed');
 const outcome=await executePlan(p,{reserve,decode,getReceipt:async name=>{const d=await get(name,true);return d?decode(d.fields):null;},commit,
  findExisting:async names=>{const r=await request(api+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:names})});if(!r.ok)throw Error('destination_preflight_failed');return existingDocumentNames(names,await r.json());},
  getDocuments:async names=>{const r=await request(api+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:names})});if(!r.ok)throw Error('verification_failed');const list=await r.json();if(!Array.isArray(list)||list.some(d=>!d.found))throw Error('destination_incomplete');return list.map(d=>d.found);}},{maxNewWrites:9000,verificationCheckpoints:true,maxVerificationReads:15000});
 if(!outcome.complete){
  if(stable(before)!==stable(await meta()))throw Error('source_changed_during_window');
  for(const [key,value] of Object.entries(snapshot.strings))if(await read('GET',key)!==value)throw Error('source_changed_during_window');
  await maintenance();
  console.log(JSON.stringify({status:'migration_window_incomplete',...outcome,planId:p.planId,archiveId,authorityReady:false}));return;
 }
 assertFinalizationComplete(outcome,p.documents);
 if(stable(before)!==stable(await meta()))throw Error('source_changed_before_certificate');
 for(const [key,value] of Object.entries(snapshot.strings))if(await read('GET',key)!==value)throw Error('source_changed_before_certificate');await maintenance();
 await reserve({reads:100,writes:10});
 const budget={day,reads:reserved.readsBaseline+reserved.reads,writes:reserved.writesBaseline+reserved.writes,basis:'reserved_upper_bound'};
 const cert={...result.certificateFields,planId:p.planId,budget},id=digest(stable(cert)),proof={...cert,id};
 const name=root+'/config/migration_authority_v1',prior=await get(name,true);
 if(prior){const old=decode(prior.fields);if(old.planId!==p.planId||old.compactDigest!==proof.compactDigest||old.launchSnapshot!==proof.launchSnapshot||stable(old.source)!==stable(proof.source))throw Error('existing_authority_conflict');}
 else{const c=await commit({writes:[{update:{name,fields:encode(proof)},currentDocument:{exists:false}}]});if(c.writeResults?.length!==1)throw Error('certificate_uncertain');}
 const verified=decode((await get(name)).fields);if(verified.planId!==p.planId||verified.canonicalVerified!==true)throw Error('certificate_readback_failed');
 console.log(JSON.stringify({status:'canonical_handoff_verified_ready_for_runtime',...outcome,summary:result.summary,planId:p.planId,certificate:verified.id,sourceRevision:before.journalRevision,archiveId,firestoreReadAttempts:gets,firestoreWriteAttempts:writeAttempts,budget,redisCommands,redisWrites:0,runtimeActivated:false}));
}
if(process.argv[1]?.endsWith('cd-migration-finalize.mjs'))main().catch(error=>{const message=String(error?.message||'');console.error(/^[a-z_0-9]+$/.test(message)?message:'handoff_stopped_safely');process.exitCode=1;});
