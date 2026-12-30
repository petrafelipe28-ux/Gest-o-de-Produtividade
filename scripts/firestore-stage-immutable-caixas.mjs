#!/usr/bin/env node
/** Cloud Shell: stage immutable box pages, NEVER publish an operational manifest.
 * --apply is explicit; reruns verify existing staged pages. SharePoint untouched.
 * This is not authorization to cut over: preliminary source may be stale. */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const project='cd-produtividade';
const root='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
const expected='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const apply=process.argv.includes('--apply');
if(process.argv.some(x=>x!=='--apply'&&x!==process.argv[0]&&x!==process.argv[1]))throw Error('UNKNOWN_ARGUMENT');
const stable=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)
 ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const hash=v=>createHash('sha256').update(typeof v==='string'?v:stable(v)).digest('hex');
function decode(v){
 if('stringValue'in v)return v.stringValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('booleanValue'in v)return v.booleanValue;
 if('nullValue'in v)return null;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 throw Error('UNSUPPORTED_FIRESTORE_VALUE');
}
function value(v){
 if(v===null)return {nullValue:null};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number'&&Number.isSafeInteger(v))return {integerValue:String(v)};
 if(typeof v==='number'&&Number.isFinite(v))return {doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(value)}};
 if(v&&typeof v==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,value(x)]))}};
 throw Error('UNSUPPORTED_BOX_VALUE');
}
async function api(path,method='GET',body){
 const response=await fetch(root+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
 if(response.status===404)return null;
 if(!response.ok)throw Error('FIRESTORE_HTTP_'+response.status);
 return response.json();
}
const field=(d,k,t)=>{const x=d?.fields?.[k]?.[t];if(x===undefined)throw Error('MISSING_'+k);return x;};
const manifest=await api('/_migration_compact_caixas/'+expected);
if(!manifest||field(manifest,'digest','stringValue')!==expected||
 field(manifest,'status','stringValue')!=='preliminary_verified'||
 Number(field(manifest,'count','integerValue'))!==42143||
 Number(field(manifest,'parts','integerValue'))!==57)throw Error('SOURCE_MANIFEST_MISMATCH');
const pages=[],ids=new Set(),codes=new Set(),proofs=[];let base=0,overlay=0,lastId='';
for(let i=0;i<57;i++){
 const source=await api('/_migration_compact_caixas/'+expected+'-p'+i);
 const payload=field(source,'payload','stringValue'),checksum=field(source,'checksum','stringValue');
 const count=Number(field(source,'count','integerValue'));
 if(field(source,'snapshot','stringValue')!==expected||
 Number(field(source,'index','integerValue'))!==i||hash(payload)!==checksum||
 Buffer.byteLength(payload)>350000)throw Error('SOURCE_PART_INVALID_'+i);
 const items=JSON.parse(payload);
 if(!Array.isArray(items)||items.length!==count)throw Error('SOURCE_PART_COUNT_'+i);
 const rows=[];
 for(const item of items){
  const row=item?.row,id=row?.id,code=row?.caixa?.trim().toUpperCase();
  if(!['base','overlay'].includes(item?.kind)||typeof id!=='string'||!id||
   typeof code!=='string'||!code||typeof row.pedido!=='string'||!row.pedido.trim()||
   !Number.isSafeInteger(row.itens)||row.itens<1||ids.has(id)||codes.has(code)||
   (lastId&&lastId>=id))throw Error('BOX_INTEGRITY_'+i);
  ids.add(id);codes.add(code);lastId=id;
  if(item.kind==='base')base++;else overlay++;
  rows.push(row);
 }
 const bytes=Buffer.byteLength(JSON.stringify(rows));
 if(bytes>450000)throw Error('OPERATIONAL_PAGE_TOO_LARGE_'+i);
 pages.push({id:expected+'_'+String(i).padStart(3,'0'),rows,sha256:hash(rows),bytes});
 proofs.push([count,checksum]);
}
if(ids.size!==42143||base!==41687||overlay!==456)throw Error('TOTALS_MISMATCH');
const baseRevision=field(manifest,'baseRevision','stringValue');
const overlayRevision=field(manifest,'overlayRevision','stringValue');
const rootProof=createHash('sha256').update(JSON.stringify({base:[baseRevision,'41687'],overlay:[overlayRevision,'456',baseRevision,'5'],parts:proofs})).digest('hex');
if(rootProof!==expected)throw Error('ROOT_DIGEST_MISMATCH');
console.log(JSON.stringify({phase:'validated',project,mode:apply?'STAGE_ONLY':'DRY_RUN',boxes:ids.size,pages:pages.length,rootDigest:expected,authorityReady:false}));
if(!apply)process.exit(0);
let created=0,existing=0;
for(const page of pages){
 const path='/_migration_caixas_immutable_pages/'+page.id;
 const doc=await api(path);
 if(doc){
  if(field(doc,'sourceDigest','stringValue')!==expected||
   field(doc,'sha256','stringValue')!==page.sha256||
   Number(field(doc,'rowCount','integerValue'))!==page.rows.length||
   Number(field(doc,'bytes','integerValue'))!==page.bytes)throw Error('STAGED_PAGE_CONFLICT_'+page.id);
  // Metadata alone is not enough: compare all existing row content.
  if(!doc.fields?.rows||hash(decode(doc.fields.rows))!==hash(page.rows))throw Error('STAGED_PAGE_CONTENT_CONFLICT_'+page.id);
  existing++;continue;
 }
 const fields={sourceDigest:expected,sha256:page.sha256,rowCount:page.rows.length,bytes:page.bytes,rows:page.rows};
 const write={update:{name:'projects/'+project+'/databases/(default)/documents/_migration_caixas_immutable_pages/'+page.id,
  fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,value(v)]))},currentDocument:{exists:false}};
 await api(':commit','POST',{writes:[write]});
 created++;
}
const markerPath='/_migration_caixas_immutable_pages/'+expected+'_manifest';
const markerFields={sourceDigest:expected,rowCount:42143,baseCount:41687,overlayCount:456,
 pageCount:pages.length,pageHashes:pages.map(p=>p.sha256),status:'staged_preliminary_not_authoritative'};
const marker=await api(markerPath);
if(marker){
 for(const [k,v] of Object.entries(markerFields)){
  if(JSON.stringify(marker.fields?.[k])!==JSON.stringify(value(v)))throw Error('STAGING_MARKER_CONFLICT');
 }
}else{
 await api(':commit','POST',{writes:[{update:{
  name:'projects/'+project+'/databases/(default)/documents/_migration_caixas_immutable_pages/'+expected+'_manifest',
  fields:Object.fromEntries(Object.entries(markerFields).map(([k,v])=>[k,value(v)]))
 },currentDocument:{exists:false}}]});
}
console.log(JSON.stringify({result:'IMMUTABLE_BOX_PAGES_STAGED',created,existing,boxes:42143,pages:57,
 sourceDigest:expected,operationalPromoted:false,sharepointChanged:false,authorityReady:false}));
