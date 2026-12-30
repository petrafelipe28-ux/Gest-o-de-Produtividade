#!/usr/bin/env node
/** Verify immutable staging after interruption/retry. Read-only.
 * This is NOT a promotion, nor proof that preliminary boxes are current. */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const digest='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const root='https://firestore.googleapis.com/v1/projects/cd-produtividade/databases/(default)/documents';
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=x=>createHash('sha256').update(stable(x)).digest('hex');
async function read(path){
 const res=await fetch(root+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});
 if(!res.ok)throw Error('STAGED_PAGE_READ_FAILED_'+res.status);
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
 throw Error('INVALID_FIRESTORE_VALUE');
}
const fields=doc=>Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[k,decode(v)]));
const manifest=fields(await read('/_migration_caixas_immutable_pages/'+digest+'_manifest'));
if(manifest.sourceDigest!==digest||manifest.rowCount!==42143||
 manifest.baseCount!==41687||manifest.overlayCount!==456||
 manifest.pageCount!==57||manifest.status!=='staged_preliminary_not_authoritative'||
 !Array.isArray(manifest.pageHashes)||manifest.pageHashes.length!==57)
 throw Error('STAGING_MANIFEST_INCONSISTENT');
let count=0;const ids=new Set(),codes=new Set();
for(let i=0;i<57;i++){
 const id=digest+'_'+String(i).padStart(3,'0');
 const page=fields(await read('/_migration_caixas_immutable_pages/'+id));
 if(page.sourceDigest!==digest||page.sha256!==manifest.pageHashes[i]||
 !Array.isArray(page.rows)||page.rows.length!==page.rowCount||
 page.bytes!==Buffer.byteLength(JSON.stringify(page.rows))||
 hash(page.rows)!==page.sha256)throw Error('STAGED_PAGE_CORRUPT_'+i);
 for(const row of page.rows){
  if(typeof row.id!=='string'||!row.id||typeof row.caixa!=='string'||
   !row.caixa.trim()||ids.has(row.id)||codes.has(row.caixa.trim().toUpperCase()))
   throw Error('STAGED_BOX_DUPLICATE_OR_INVALID_'+i);
  ids.add(row.id);codes.add(row.caixa.trim().toUpperCase());
 }
 count+=page.rowCount;
}
if(count!==42143||ids.size!==count)throw Error('STAGED_BOX_COUNT_MISMATCH');
console.log(JSON.stringify({result:'STAGED_BOX_PAGES_VERIFIED',mode:'READ_ONLY',
 project:'cd-produtividade',pages:57,boxes:count,sourceDigest:digest,
 authorityReady:false,operationalPromoted:false,sharepointChanged:false},null,2));
