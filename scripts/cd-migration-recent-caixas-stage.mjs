// Live preliminary staging, not a complete or authoritative snapshot.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {plan} from './cd-migration-batch-plan.mjs';
const project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2';
const root='projects/'+project+'/databases/(default)/documents/';
const api='https://firestore.googleapis.com/v1/',source='https://sensible-drake-283529.upstash.io';
const base='base:caixas:v2',overlay='base:caixas:redis_primary:v1',limit=5000,block='caixas-recentes-20261214-v1';
const hash=s=>createHash('sha256').update(s).digest('hex');
function choose(rows){
 const ids=new Set(),codes=new Set();
 for(const {row:r} of rows){
  const code=typeof r.caixa==='string'?r.caixa.trim().toUpperCase():'';
  if(typeof r.id!=='string'||!r.id||!code||typeof r.pedido!=='string'||!r.pedido.trim()||!Number.isSafeInteger(r.itens)||r.itens<1||ids.has(r.id)||codes.has(code))throw Error('invalid_or_duplicate_box');
  ids.add(r.id);codes.add(code);
 }
 const ranked=rows.map(x=>{const capture=Date.parse(x.row.data_captacao||''),updated=Date.parse(x.row.updatedAt||'');return {...x,rank:Number.isFinite(updated)?updated:Number.isFinite(capture)?capture:null};});
 ranked.sort((a,b)=>(b.rank??-Infinity)-(a.rank??-Infinity)||(a.row.id<b.row.id?-1:a.row.id>b.row.id?1:0));
 return ranked.filter(x=>x.rank!==null).slice(0,limit);
}
function compactParts(rows){
 const ordered=[...rows].sort((a,b)=>a.row.id<b.row.id?-1:a.row.id>b.row.id?1:0);
 const parts=[];let pending=[];
 const finish=()=>{if(pending.length){const raw=JSON.stringify(pending);parts.push({raw,count:pending.length,checksum:hash(raw)});pending=[];}};
 for(const r of ordered){
  if(Buffer.byteLength(JSON.stringify(r))>100000)throw Error('oversize_row');
  if(pending.length>=750||Buffer.byteLength(JSON.stringify([...pending,r]))>350000)finish();
  pending.push(r);
 }
 finish();return parts;
}
async function main(){
 if(process.argv.includes('--self-test')){
  const make=(id,updatedAt)=>({row:{id,caixa:id,pedido:'P',itens:1,updatedAt},kind:'base'});
  assert.deepEqual(choose([make('old','2026-11-01'),make('new','2026-12-01')]).map(x=>x.row.id),['new','old']);
  assert.throws(()=>choose([make('a','2026-11-01'),make('a','2026-11-01')]),/invalid_or_duplicate_box/);
  const parts=compactParts(Array.from({length:1601},(_,i)=>make('id'+i,'2026-12-01')));
  assert.equal(parts.reduce((s,p)=>s+p.count,0),1601);
  assert(parts.every(p=>p.count<=750&&Buffer.byteLength(p.raw)<=350000&&hash(p.raw)===p.checksum));
  console.log('Synthetic recency, duplicate and compact partition tests passed.');return;
 }
 const compact=process.argv.includes('--compact');
 if(!compact&&!process.argv.includes('--stage'))throw Error('explicit_stage_required');
 const e=process.env;if(e.CD_MIGRATION_CAPTURE_AUTHORIZED!=='yes')throw Error('authorization_required');
 const token=e.CD_MIGRATION_READ_ONLY_TOKEN;
 if(!token||!e.CD_MIGRATION_FIREBASE_API_KEY||!e.CD_MIGRATION_FIREBASE_EMAIL||!e.CD_MIGRATION_FIREBASE_PASSWORD)throw Error('credentials_required');
 const req=(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(30000)});
 const auth=await req('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(e.CD_MIGRATION_FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e.CD_MIGRATION_FIREBASE_EMAIL,password:e.CD_MIGRATION_FIREBASE_PASSWORD,returnSecureToken:true})});
 if(!auth.ok)throw Error('auth_failed');
 const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));
 if(a.localId!==uid||claims.sub!==uid||claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project)throw Error('identity_mismatch');
 const headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'};
 let reads=0,writeAttempts=0,confirmedWrites=0,firestoreGets=0;
 async function read(...cmd){
  if(++reads>150)throw Error('redis_cap');
  if(!['HMGET','HLEN','HSCAN'].includes(cmd[0])||![base,overlay].includes(cmd[1]))throw Error('redis_command_denied');
  const r=await req(source,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(cmd)});
  if(!r.ok)throw Error('redis_http_'+r.status);const b=await r.json();if(b.error||!Object.hasOwn(b,'result'))throw Error('redis_error');return b.result;
 }
 async function meta(){
  const b=await read('HMGET',base,'__revision','__count'),o=await read('HMGET',overlay,'__revision','__count','__source_revision','__receipts');
  const bn=Number(b?.[1]),on=Number(o?.[1]),receipts=Number(o?.[3]);
  if(!Array.isArray(b)||!b[0]||!/^\d+$/.test(b[1]||'')||!Number.isSafeInteger(bn)||bn<1||Number(await read('HLEN',base))!==bn+2)throw Error('base_metadata_invalid');
  if(!Array.isArray(o)||!o[0]||o[2]!==b[0]||!/^\d+$/.test(o[1]||'')||!/^\d+$/.test(o[3]||'')||!Number.isSafeInteger(on)||!Number.isSafeInteger(receipts)||Number(await read('HLEN',overlay))!==on+receipts+4)throw Error('overlay_metadata_invalid');
  return {b,o,bn,on};
 }
 async function scan(key,count,kind){
  let cursor='0';const seen=new Map(),rows=[];
  do{
   const p=await read('HSCAN',key,cursor,'MATCH','box:*','COUNT','1024');
   if(!Array.isArray(p)||!Array.isArray(p[1])||p[1].length%2||!/^\d+$/.test(String(p[0])))throw Error('scan_invalid');
   cursor=String(p[0]);
   for(let i=0;i<p[1].length;i+=2){const f=p[1][i],raw=p[1][i+1];if(seen.has(f)){if(seen.get(f)!==raw)throw Error('changed_during_scan');continue;}seen.set(f,raw);const row=JSON.parse(raw);if(f!=='box:'+(kind==='base'?row.id:row.caixa))throw Error('field_mismatch');rows.push({row,kind});}
  }while(cursor!=='0');
  if(rows.length!==count)throw Error('scan_count_mismatch');return rows;
 }
 const before=await meta(),rows=[...await scan(base,before.bn,'base'),...await scan(overlay,before.on,'overlay')],after=await meta();
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error('source_revision_changed');
 const picked=choose(rows);if(!picked.length)throw Error('no_dated_rows');
 if(compact){
  const parts=compactParts(rows),str=s=>({stringValue:s}),num=n=>({integerValue:String(n)});
  if(parts.length>180)throw Error('compact_part_cap');
  const digest=hash(JSON.stringify({base:before.b,overlay:before.o,parts:parts.map(p=>[p.count,p.checksum])}));
  const prefix=root+'_migration_compact_caixas/'+digest;
  async function getDoc(name){firestoreGets++;const r=await req(api+name,{headers});if(r.status===404)return null;if(!r.ok)throw Error('firestore_get_'+r.status);return (await r.json()).fields;}
  async function put(name,fields){
   if(++writeAttempts>181)throw Error('compact_write_cap');
   const r=await req(api+root.slice(0,-1)+':commit',{method:'POST',headers,body:JSON.stringify({writes:[{update:{name,fields},currentDocument:{exists:false}}]})});
   if(!r.ok)throw Error('compact_commit_http_'+r.status);
   if((await r.json()).writeResults?.length!==1)throw Error('compact_commit_uncertain');confirmedWrites++;
  }
  for(let i=0;i<parts.length;i++){
   const part=parts[i],name=prefix+'-p'+i,old=await getDoc(name);
   if(old){if(old.checksum?.stringValue!==part.checksum||old.payload?.stringValue!==part.raw||Number(old.count?.integerValue)!==part.count)throw Error('compact_part_conflict');}
   else await put(name,{payload:str(part.raw),checksum:str(part.checksum),count:num(part.count),index:num(i),snapshot:str(digest)});
  }
  // Independently read all parts back, verify exact bytes and total count before manifest.
  let count=0;
  for(let i=0;i<parts.length;i++){const saved=await getDoc(prefix+'-p'+i),p=parts[i];if(!saved||hash(saved.payload?.stringValue||'')!==p.checksum||saved.checksum?.stringValue!==p.checksum||Number(saved.count?.integerValue)!==p.count)throw Error('compact_verify_failed');count+=p.count;}
  if(count!==rows.length)throw Error('compact_count_mismatch');
  const previous=await getDoc(prefix);
  if(previous){if(previous.digest?.stringValue!==digest||Number(previous.count?.integerValue)!==count||previous.status?.stringValue!=='preliminary_verified')throw Error('compact_manifest_conflict');}
  else await put(prefix,{digest:str(digest),status:str('preliminary_verified'),count:num(count),parts:num(parts.length),baseRevision:str(before.b[0]),overlayRevision:str(before.o[0]),baseCount:num(before.bn),overlayCount:num(before.on),source:str('redis_durable_plus_additive_overlay'),capturedAt:str(new Date().toISOString())});
  console.log(JSON.stringify({status:'compact_snapshot_verified',boxes:count,base:before.bn,overlay:before.on,parts:parts.length,redisCommands:reads,firestoreGetAttempts:firestoreGets,confirmedWrites,manifest:digest,productionActivated:false,otherSourcesReconciliationPending:true}));return;
 }
 const p=plan(picked.map(x=>({collection:'caixas_base',id:x.row.id,data:x.row})));
 const kinds=new Map(picked.map(x=>[x.row.id,x.kind]));
 const stageWrites=p.batches.flatMap(b=>b.body.writes.slice(0,-1)).map(w=>{
  const id=w.update.name.slice(w.update.name.lastIndexOf('/')+1);
  return {...w,update:{name:root+'_migration_caixas_stage/'+hash(id),fields:{row:{mapValue:{fields:w.update.fields}},sourceKind:{stringValue:kinds.get(id)},baseRevision:{stringValue:before.b[0]},overlayRevision:{stringValue:before.o[0]},block:{stringValue:block}}}};
 });
 // Preserve the most recent ordering even though the generic planner sorts by ID.
 const byId=new Map(stageWrites.map(w=>[w.update.name,w]));
 const ordered=picked.map(x=>byId.get(root+'_migration_caixas_stage/'+hash(x.row.id)));
 if(ordered.some(x=>!x))throw Error('ordering_mismatch');
 const checksum=hash(JSON.stringify(ordered)),lock=root+'_migration_receipts/'+block;
 const str=s=>({stringValue:s});
 async function get(name){firestoreGets++;const r=await req(api+name,{headers});if(r.status===404)return null;if(!r.ok)throw Error('firestore_get_'+r.status);return r.json();}
 async function commit(writes){
  if(writes.length>250||Buffer.byteLength(JSON.stringify({writes}))>7500000||writeAttempts+writes.length>5100)throw Error('write_cap');
  writeAttempts+=writes.length;
  const r=await req(api+root.slice(0,-1)+':commit',{method:'POST',headers,body:JSON.stringify({writes})});
  if(!r.ok)throw Error('commit_http_'+r.status);
  const result=await r.json();if(result.writeResults?.length!==writes.length)throw Error('commit_uncertain');
  confirmedWrites+=writes.length;
 }
 const prior=await get(lock);
 if(prior&&prior.fields?.checksum?.stringValue!==checksum)throw Error('existing_plan_conflict');
 if(!prior)await commit([{update:{name:lock,fields:{kind:str('preliminary_staging_not_authoritative'),checksum:str(checksum),baseRevision:str(before.b[0]),overlayRevision:str(before.o[0]),count:{integerValue:String(ordered.length)}}},currentDocument:{exists:false}}]);
 let completed=0;
 for(let i=0;i<ordered.length;i+=249){
  const batch=ordered.slice(i,i+249),index=i/249,name=lock+'-'+index,sha=hash(JSON.stringify(batch)),existing=await get(name);
  if(existing){if(existing.fields?.checksum?.stringValue!==sha||Number(existing.fields?.count?.integerValue)!==batch.length)throw Error('batch_receipt_conflict');}
  else await commit([...batch,{update:{name,fields:{checksum:str(sha),count:{integerValue:String(batch.length)},block:str(block)}},currentDocument:{exists:false}}]);
  completed+=batch.length;
 }
 const finalName=lock+'-complete',finished=await get(finalName);
 if(finished&&finished.fields?.checksum?.stringValue!==checksum)throw Error('completion_conflict');
 if(!finished)await commit([{update:{name:finalName,fields:{checksum:str(checksum),count:{integerValue:String(completed)},status:str('preliminary_only')}},currentDocument:{exists:false}}]);
 console.log(JSON.stringify({status:'preliminary_staging_complete',sourceRows:rows.length,staged:completed,undated:rows.filter(x=>!Number.isFinite(Date.parse(x.row.updatedAt||''))&&!Number.isFinite(Date.parse(x.row.data_captacao||''))).length,latest:new Date(picked[0].rank).toISOString(),oldest:new Date(picked.at(-1).rank).toISOString(),redisCommands:reads,firestoreGetAttempts:firestoreGets,writeAttempts,confirmedWrites,collection:'_migration_caixas_stage',productionActivated:false}));
}
main().catch(e=>{const m=String(e?.message||'');console.error(/^[a-z_]+(?:\d+)?$/.test(m)?m:'stage_failed');console.error('Stopped without automatic retries; check receipts before any repeat.');process.exitCode=1;});
