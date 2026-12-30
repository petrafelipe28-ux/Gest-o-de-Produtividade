#!/usr/bin/env node
/**
 * Reconcile 42,143 verified PRELIMINARY Firestore boxes with the current
 * additive Redis-primary overlay. Read-only by default. --stage creates a NEW
 * immutable candidate; never touches operational authority or SharePoint.
 *
 * Prerequisites in Cloud Shell:
 *   gcloud authenticated to cd-produtividade
 *   UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set locally (never paste tokens into chat)
 *
 * Only metadata and digests are printed; no customer orders or credentials.
 */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const PROJECT='cd-produtividade';
const DIGEST='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const ROOT='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents';
const PATH='projects/'+PROJECT+'/databases/(default)/documents';
const REDIS_BASE='base:caixas:v2',REDIS_OVERLAY='base:caixas:redis_primary:v1';
const stage=process.argv.includes('--stage');
if(process.argv.slice(2).some(x=>x!=='--stage'))throw Error('UNKNOWN_ARGUMENT');
const REDIS_URL=process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/,'');
const REDIS_TOKEN=process.env.UPSTASH_REDIS_REST_TOKEN;
if(!REDIS_URL||!/^https:\/\//.test(REDIS_URL)||!REDIS_TOKEN)
 throw Error('UPSTASH_REDIS_REST_URL_AND_TOKEN_REQUIRED_LOCALLY');
const GOOGLE_TOKEN=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
if(!GOOGLE_TOKEN)throw Error('GCLOUD_AUTH_REQUIRED');
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=x=>createHash('sha256').update(typeof x==='string'?x:stable(x)).digest('hex');
function assert(cond,code){if(!cond)throw Error(code);}
async function redis(cmd){
 const res=await fetch(REDIS_URL,{method:'POST',
  headers:{Authorization:'Bearer '+REDIS_TOKEN,'Content-Type':'application/json'},
  body:JSON.stringify(cmd),signal:AbortSignal.timeout(60000)});
 if(!res.ok)throw Error('REDIS_HTTP_'+res.status);
 const doc=await res.json();
 if(doc?.error)throw Error('REDIS_QUERY_ERROR');
 return doc.result;
}
async function firestore(path,method='GET',body){
 const res=await fetch(ROOT+path,{method,
  headers:{Authorization:'Bearer '+GOOGLE_TOKEN,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
 if(res.status===404)return null;
 if(!res.ok)throw Error('FIRESTORE_HTTP_'+res.status+'_'+path.split('?')[0]);
 return res.json();
}
function decode(v){
 if('stringValue'in v)return v.stringValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('booleanValue'in v)return v.booleanValue;
 if('nullValue'in v)return null;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 throw Error('FIRESTORE_UNEXPECTED_VALUE');
}
function encode(v){
 if(v===null)return {nullValue:null};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number'&&Number.isSafeInteger(v))return {integerValue:String(v)};
 if(typeof v==='number'&&Number.isFinite(v))return {doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(v)
  .filter(([,x])=>x!==undefined).map(([k,x])=>[k,encode(x)]))}};
 throw Error('UNSUPPORTED_BOX_VALUE');
}
function fields(doc){
 return Object.fromEntries(Object.entries(doc?.fields||{}).map(([k,v])=>[k,decode(v)]));
}
function checkRow(row){
 assert(row&&typeof row==='object'&&!Array.isArray(row)&&
  typeof row.id==='string'&&!!row.id&&
  typeof row.caixa==='string'&&!!row.caixa.trim()&&
  typeof row.pedido==='string'&&!!row.pedido.trim()&&
  Number.isSafeInteger(row.itens)&&row.itens>0,'BOX_ROW_INVALID');
 if(row.data_captacao!=null)assert(
  typeof row.data_captacao==='string'&&Number.isFinite(Date.parse(row.data_captacao)),
  'BOX_DATE_INVALID');
}
function sameBusiness(a,b){
 return a.id===b.id&&a.caixa.trim().toUpperCase()===b.caixa.trim().toUpperCase()&&
 a.pedido.trim()===b.pedido.trim()&&a.itens===b.itens&&
 String(a.data_captacao||'')===String(b.data_captacao||'')&&
 String(a.cep_entrega||'')===String(b.cep_entrega||'')&&
 String(a.rota||'')===String(b.rota||'');
}
async function redisMeta(){
 const b=await redis(['HMGET',REDIS_BASE,'__revision','__count']);
 const o=await redis(['HMGET',REDIS_OVERLAY,'__revision','__source_revision','__count','__receipts']);
 const [baseFields,overlayFields]=await Promise.all([
  redis(['HLEN',REDIS_BASE]),redis(['HLEN',REDIS_OVERLAY])]);
 assert(Array.isArray(b)&&Array.isArray(o)&&
  typeof b[0]==='string'&&/^\d+$/.test(String(b[1]))&&
  typeof o[0]==='string'&&o[1]===b[0]&&/^\d+$/.test(String(o[2]))&&
  /^\d+$/.test(String(o[3])),'REDIS_METADATA_INVALID');
 assert(Number(b[1])+2===baseFields&&Number(o[2])+Number(o[3])+4===overlayFields,
  'REDIS_FIELD_TOTAL_INVALID');
 return {baseRevision:b[0],baseCount:Number(b[1]),overlayRevision:o[0],
  overlayCount:Number(o[2]),overlayReceipts:Number(o[3])};
}
const before=await redisMeta();
assert(before.baseCount===41687&&before.overlayCount>=456&&before.overlayReceipts>=5,
 'SOURCE_OUTSIDE_RECONCILIATION_SCOPE');
const original=fields(await firestore('/_migration_compact_caixas/'+DIGEST));
assert(original.digest===DIGEST&&original.status==='preliminary_verified'&&
 original.baseRevision===before.baseRevision&&original.baseCount===41687&&
 original.overlayCount===456&&original.count===42143&&original.parts===57,
 'ARCHIVE_SOURCE_REVISION_MISMATCH');
const baseline=[],oldOverlay=[],boxIds=new Set(),boxCodes=new Set(),oldCodes=new Set();
for(let i=0;i<57;i++){
 const part=fields(await firestore('/_migration_compact_caixas/'+DIGEST+'-p'+i));
 assert(part.snapshot===DIGEST&&part.index===i&&
 hash(part.payload)===part.checksum,'SOURCE_ARCHIVE_PART_INVALID_'+i);
 for(const entry of JSON.parse(part.payload)){
  assert(entry?.kind==='base'||entry?.kind==='overlay','SOURCE_KIND_INVALID');
  const row=entry.row;checkRow(row);
  const code=row.caixa.trim().toUpperCase();
  assert(!boxIds.has(row.id)&&!boxCodes.has(code),'SOURCE_DUPLICATE_BOX');
  boxIds.add(row.id);boxCodes.add(code);
  if(entry.kind==='base')baseline.push(row);
  else{oldOverlay.push(row);oldCodes.add(code);}
 }
}
assert(baseline.length===41687&&oldOverlay.length===456,'SOURCE_ARCHIVE_COUNT_INVALID');
const current=new Map();let cursor='0',scanPasses=0;
do{
 const result=await redis(['HSCAN',REDIS_OVERLAY,cursor,'MATCH','box:*','COUNT','300']);
 assert(Array.isArray(result)&&result.length===2&&Array.isArray(result[1]),'REDIS_SCAN_INVALID');
 cursor=String(result[0]);
 for(let i=0;i<result[1].length;i+=2){
  const field=result[1][i],item=JSON.parse(result[1][i+1]);
  checkRow(item);
  const code=item.caixa.trim().toUpperCase();
  assert(field==='box:'+code&&!current.has(code),'REDIS_OVERLAY_DUPLICATE');
  current.set(code,item);
 }
 scanPasses++;
 assert(scanPasses<500,'REDIS_SCAN_BUDGET_EXCEEDED');
}while(cursor!=='0');
assert(current.size===before.overlayCount,'REDIS_OVERLAY_COUNT_MISMATCH');
for(const row of oldOverlay){
 const next=current.get(row.caixa.trim().toUpperCase());
 assert(next&&sameBusiness(row,next),'PREVIOUS_OVERLAY_CHANGED_REVIEW_REQUIRED');
}
// Independently scan the entire original Redis baseline. A revision is not proof
// against out-of-band HSET edits: compare all 41,687 business records.
const liveBaseline=new Map();let baselineCursor='0',baselinePasses=0;
do{
 const result=await redis(['HSCAN',REDIS_BASE,baselineCursor,'MATCH','box:*','COUNT','500']);
 assert(Array.isArray(result)&&result.length===2&&Array.isArray(result[1]),
  'BASELINE_REDIS_SCAN_INVALID');
 baselineCursor=String(result[0]);
 for(let i=0;i<result[1].length;i+=2){
  const field=result[1][i],item=JSON.parse(result[1][i+1]);
  checkRow(item);
  assert(field==='box:'+item.id&&!liveBaseline.has(item.id),
   'BASELINE_FIELD_INTEGRITY_INVALID');
  liveBaseline.set(item.id,item);
 }
 baselinePasses++;
 assert(baselinePasses<1000,'BASELINE_SCAN_BUDGET_EXCEEDED');
}while(baselineCursor!=='0');
assert(liveBaseline.size===before.baseCount,'BASELINE_LIVE_COUNT_MISMATCH');
for(const row of baseline){
 const live=liveBaseline.get(row.id);
 assert(live&&sameBusiness(row,live),'BASELINE_CHANGED_REVIEW_REQUIRED');
}
const delta=[...current].filter(([code])=>!oldCodes.has(code)).map(([,row])=>row);
assert(delta.length===before.overlayCount-456,'REDIS_OVERLAY_DELTA_MISMATCH');
for(const row of delta){
 const code=row.caixa.trim().toUpperCase();
 assert(!boxIds.has(row.id)&&!boxCodes.has(code),'NEW_BOX_CONFLICT');
 boxIds.add(row.id);boxCodes.add(code);
}
const after=await redisMeta();
assert(stable(before)===stable(after),'REDIS_CHANGED_DURING_RECONCILIATION');
const candidate=[...liveBaseline.values(),...current.values()].sort((a,b)=>a.id.localeCompare(b.id));
assert(candidate.length===before.baseCount+before.overlayCount&&
 boxIds.size===candidate.length,'RECONCILED_TOTAL_MISMATCH');
const candidateDigest=hash({source:DIGEST,baseRevision:before.baseRevision,
 overlayRevision:before.overlayRevision,overlayReceipts:before.overlayReceipts,
 boxes:hash(candidate)});
const target='_migration_caixas_reconciled_pages/';
const pages=[];let rows=[],bytes=2;
for(const row of candidate){
 const size=Buffer.byteLength(JSON.stringify(row),'utf8');
 assert(size+2<400000,'BOX_ROW_OVERSIZED');
 if(rows.length&&bytes+size+1>400000){
  pages.push(rows);rows=[];bytes=2;
 }
 rows.push(row);bytes+=size+(rows.length>1?1:0);
}
if(rows.length)pages.push(rows);
assert(pages.length<=120,'CANDIDATE_TOO_MANY_PAGES');
const report={phase:'reconciled',project:PROJECT,mode:stage?'STAGE_ONLY':'READ_ONLY',
 originalBoxes:42143,base:baseline.length,oldOverlay:456,
 currentOverlay:before.overlayCount,newBoxes:delta.length,
 candidateBoxes:candidate.length,redisReceipts:before.overlayReceipts,
 pages:pages.length,candidateDigest,sourceStable:true,
 productionActivated:false,sharepointChanged:false,authorityReady:false};
console.log(JSON.stringify(report));
if(!stage)process.exit(0);
let created=0,existing=0;
for(let i=0;i<pages.length;i++){
 const id=candidateDigest+'_'+String(i).padStart(3,'0');
 const values={sourceDigest:DIGEST,candidateDigest,pageIndex:i,
  sha256:hash(pages[i]),rowCount:pages[i].length,rows:pages[i]};
 const found=await firestore('/'+target+id);
 if(found){
  const previous=fields(found);
  assert(stable(previous)===stable(values),'STAGED_CANDIDATE_CONFLICT_'+i);
  existing++;continue;
 }
 const update={name:PATH+'/'+target+id,
  fields:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,encode(v)]))};
 await firestore(':commit','POST',{writes:[{update,currentDocument:{exists:false}}]});
 created++;
}
assert(stable(await redisMeta())===stable(before),'REDIS_CHANGED_BEFORE_MANIFEST');
const marker={status:'reconciled_candidate_not_authoritative',candidateDigest,
 sourceDigest:DIGEST,baseRevision:before.baseRevision,
 overlayRevision:before.overlayRevision,overlayReceipts:before.overlayReceipts,
 baseCount:before.baseCount,overlayCount:before.overlayCount,
 boxCount:candidate.length,pageCount:pages.length,pageHashes:pages.map(hash)};
const markerId=candidateDigest+'_manifest';
const existingMarker=await firestore('/'+target+markerId);
if(existingMarker)assert(stable(fields(existingMarker))===stable(marker),'CANDIDATE_MARKER_CONFLICT');
else{
 await firestore(':commit','POST',{writes:[{update:{name:PATH+'/'+target+markerId,
  fields:Object.fromEntries(Object.entries(marker).map(([k,v])=>[k,encode(v)]))},
  currentDocument:{exists:false}}]});
}
console.log(JSON.stringify({result:'RECONCILED_BOX_CANDIDATE_STAGED',created,existing,
 boxes:candidate.length,pages:pages.length,candidateDigest,
 operationalPromoted:false,sharepointChanged:false,authorityReady:false}));
