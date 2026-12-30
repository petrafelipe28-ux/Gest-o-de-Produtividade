#!/usr/bin/env node
/** Explicit one-time publication of reconciled boxes into the Firestore operational
 * manifest. Does NOT enable the app, Render, or SharePoint.
 * Requires --publish-boxes and the fixed candidate digest; fails closed.
 */
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {planReconciledBoxPromotion} from '../server/firestoreBoxPromotionPlan.ts';
import {planOperationalPages} from '../server/firestoreOperationalPartition.ts';
const PROJECT='cd-produtividade';
const SOURCE='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const CANDIDATE='b5ea089153125e687d6634b46addfa057c757379fb6bf1b6ce26b026d7e20f7d';
const ROOT='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents';
const DOC='projects/'+PROJECT+'/databases/(default)/documents';
if(process.argv.length!==4||process.argv[2]!=='--publish-boxes'||process.argv[3]!==CANDIDATE)
 throw Error('EXPLICIT_CANDIDATE_CONFIRMATION_REQUIRED');
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
if(!token)throw Error('GCLOUD_AUTH_REQUIRED');
const stable=(x:unknown)=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=(x:unknown)=>createHash('sha256').update(stable(x)).digest('hex');
function decode(v:any):any{
 if('stringValue'in v)return v.stringValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('booleanValue'in v)return v.booleanValue;
 if('nullValue'in v)return null;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 throw Error('INVALID_FIRESTORE_VALUE');
}
function encode(v:any):any{
 if(v===null)return {nullValue:null};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number'&&Number.isSafeInteger(v))return {integerValue:String(v)};
 if(typeof v==='number'&&Number.isFinite(v))return {doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
 throw Error('INVALID_FIRESTORE_ENCODE');
}
function unpack(doc:any):any{
 if(!doc?.fields)throw Error('FIRESTORE_DOCUMENT_MISSING');
 return Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)]));
}
async function call(path:string,method='GET',body?:unknown){
 const res=await fetch(ROOT+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(90000)});
 if(res.status===404&&method==='GET')return null;
 if(!res.ok)throw Error('FIRESTORE_OPERATION_FAILED_'+res.status+'_'+path.split('?')[0]);
 return res.json();
}
const path='/_migration_caixas_reconciled_pages/';
const marker=unpack(await call(path+CANDIDATE+'_manifest'));
if(marker.status!=='reconciled_candidate_not_authoritative'||marker.candidateDigest!==CANDIDATE||
 marker.sourceDigest!==SOURCE||marker.baseCount!==41687||marker.overlayCount!==877||
 marker.overlayReceipts!==6||marker.boxCount!==42564||marker.pageCount!==20)
 throw Error('CANDIDATE_MARKER_CHANGED');
const sourcePages:Record<string,unknown>[][]=[];
for(let i=0;i<marker.pageCount;i++){
 const p=unpack(await call(path+CANDIDATE+'_'+String(i).padStart(3,'0')));
 if(p.candidateDigest!==CANDIDATE||p.sourceDigest!==SOURCE||p.pageIndex!==i||
 p.sha256!==marker.pageHashes[i]||p.rowCount!==p.rows?.length)
 throw Error('CANDIDATE_PAGE_CHANGED_'+i);
 sourcePages.push(p.rows);
}
const plan=planReconciledBoxPromotion({sourceDigest:SOURCE,candidateDigest:CANDIDATE,
 baseRevision:marker.baseRevision,overlayRevision:marker.overlayRevision,
 overlayReceipts:marker.overlayReceipts,boxCount:marker.boxCount,pageHashes:marker.pageHashes},sourcePages);
const manifestPath='/_operational_manifest_v2/caixas_base';
if(await call('/_operational_v1/caixas_base'))throw Error('LEGACY_BOX_AUTHORITY_EXISTS');
if(await call(manifestPath))throw Error('OPERATIONAL_BOX_AUTHORITY_EXISTS');
const maintenance=await call('/_operational_manifest_maintenance/caixas_base');
if(maintenance&&unpack(maintenance).token!==null)throw Error('BOX_MAINTENANCE_LOCKED');
const pages=planOperationalPages(plan.rows);
if(pages.length>20)throw Error('BOX_PUBLICATION_TOO_MANY_PAGES');
const generation=randomUUID();
const descriptors=pages.map(p=>({id:generation+'_'+p.index,bytes:p.bytes,sha256:hash(p.rows)}));
const manifest={schema:2,revision:1,generation,rowCount:plan.boxCount,pages:descriptors};
const write=async(name:string,fields:Record<string,unknown>)=>
 call(':commit','POST',{writes:[{update:{name:DOC+'/'+name,
 fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,encode(v)]))},
 currentDocument:{exists:false}}]});
for(const page of pages){
 await write('_operational_manifest_v2/caixas_base/pages/'+descriptors[page.index].id,
  {rows:page.rows,createdAtMs:Date.now()});
}
if(await call(manifestPath))throw Error('OPERATIONAL_BOX_AUTHORITY_CHANGED');
if(await call('/_operational_v1/caixas_base'))throw Error('LEGACY_BOX_AUTHORITY_CHANGED');
await write('_operational_manifest_v2/caixas_base',manifest);
const published=unpack(await call(manifestPath));
if(stable(published)!==stable(manifest))throw Error('PUBLISHED_MANIFEST_MISMATCH');
console.log(JSON.stringify({result:'BOX_OPERATIONAL_MANIFEST_PUBLISHED',project:PROJECT,
 boxes:plan.boxCount,pages:pages.length,candidateDigest:CANDIDATE,
 manifestRevision:1,sharepointChanged:false,appActivated:false}));
