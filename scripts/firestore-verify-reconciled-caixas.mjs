#!/usr/bin/env node
/** Independent, read-only audit of the reconciled box candidate.
 * No Upstash credentials required. Never publishes operational authority.
 */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const PROJECT='cd-produtividade';
const SOURCE='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const CANDIDATE='b5ea089153125e687d6634b46addfa057c757379fb6bf1b6ce26b026d7e20f7d';
const ROOT='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents';
if(process.argv.length!==2)throw Error('READ_ONLY_NO_ARGUMENTS');
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
if(!token)throw Error('GCLOUD_AUTH_REQUIRED');
const stable=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
 ?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
const hash=value=>createHash('sha256').update(typeof value==='string'?value:stable(value)).digest('hex');
function ensure(value,code){if(!value)throw Error(code);}
async function read(path){
 const response=await fetch(ROOT+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});
 if(response.status===404)return null;
 if(!response.ok)throw Error('FIRESTORE_READ_FAILED_'+response.status);
 return response.json();
}
function decode(v){
 if('stringValue'in v)return v.stringValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('booleanValue'in v)return v.booleanValue;
 if('nullValue'in v)return null;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 throw Error('UNEXPECTED_FIRESTORE_FIELD');
}
function unpack(doc){
 ensure(doc?.fields&&typeof doc.fields==='object','CANDIDATE_DOCUMENT_MISSING');
 return Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)]));
}
const collection='/_migration_caixas_reconciled_pages/';
const manifest=unpack(await read(collection+CANDIDATE+'_manifest'));
ensure(manifest.status==='reconciled_candidate_not_authoritative'&&
 manifest.candidateDigest===CANDIDATE&&manifest.sourceDigest===SOURCE&&
 manifest.baseCount===41687&&manifest.overlayCount===877&&
 manifest.overlayReceipts===6&&manifest.boxCount===42564&&
 manifest.pageCount===20&&Array.isArray(manifest.pageHashes)&&
 manifest.pageHashes.length===manifest.pageCount,'CANDIDATE_MANIFEST_INVALID');
ensure(typeof manifest.baseRevision==='string'&&typeof manifest.overlayRevision==='string'&&
 manifest.baseRevision.length>0&&manifest.overlayRevision.length>0,
 'CANDIDATE_SOURCE_REVISIONS_MISSING');

const ids=new Set(),codes=new Set(),rows=[];let pageCount=0;
for(let i=0;i<manifest.pageCount;i++){
 const id=CANDIDATE+'_'+String(i).padStart(3,'0');
 const page=unpack(await read(collection+id));
 ensure(page.candidateDigest===CANDIDATE&&page.sourceDigest===SOURCE&&page.pageIndex===i&&
 Array.isArray(page.rows)&&page.rowCount===page.rows.length&&
 page.sha256===manifest.pageHashes[i]&&hash(page.rows)===page.sha256,
 'CANDIDATE_PAGE_CORRUPT_'+i);
 for(const row of page.rows){
  ensure(row&&typeof row.id==='string'&&row.id.length>0&&
   typeof row.caixa==='string'&&row.caixa.trim()&&
   typeof row.pedido==='string'&&row.pedido.trim()&&
   Number.isSafeInteger(row.itens)&&row.itens>0,'CANDIDATE_BOX_INVALID');
  const code=row.caixa.trim().toUpperCase();
  ensure(!ids.has(row.id)&&!codes.has(code),'CANDIDATE_DUPLICATE_BOX');
  ids.add(row.id);codes.add(code);rows.push(row);
 }
 pageCount++;
}
ensure(pageCount===20&&rows.length===manifest.boxCount&&ids.size===rows.length,
 'CANDIDATE_BOX_COUNT_MISMATCH');
rows.sort((a,b)=>a.id.localeCompare(b.id));
const recomputed=hash({source:SOURCE,baseRevision:manifest.baseRevision,
 overlayRevision:manifest.overlayRevision,overlayReceipts:manifest.overlayReceipts,
 boxes:hash(rows)});
ensure(recomputed===CANDIDATE,'CANDIDATE_GLOBAL_DIGEST_MISMATCH');
// This audit must never silently imply operational publication.
const legacy=await read('/_operational_v1/caixas_base');
const operationalManifest=await read('/_operational_manifest_v2/caixas_base');
console.log(JSON.stringify({result:'RECONCILED_BOX_CANDIDATE_VERIFIED',mode:'READ_ONLY',
 project:PROJECT,boxes:rows.length,pages:pageCount,candidateDigest:CANDIDATE,
 globalDigestVerified:true,duplicates:0,legacyOperationalBoxPresent:!!legacy,
 operationalManifestPresent:!!operationalManifest,
 operationalPromoted:false,sharepointChanged:false,authorityReady:false}));
