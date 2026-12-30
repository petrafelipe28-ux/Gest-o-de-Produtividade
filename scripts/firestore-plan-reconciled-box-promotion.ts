#!/usr/bin/env node
/** Read-only cloud preflight of the verified 42,564-box reconciliation candidate.
 * Run with npx tsx scripts/firestore-plan-reconciled-box-promotion.ts in Cloud Shell.
 * Never writes, publishes, changes SharePoint, or touches Redis.
 */
import {execFileSync} from 'node:child_process';
import {planReconciledBoxPromotion} from '../server/firestoreBoxPromotionPlan.ts';

const PROJECT='cd-produtividade';
const SOURCE='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const CANDIDATE='b5ea089153125e687d6634b46addfa057c757379fb6bf1b6ce26b026d7e20f7d';
const ROOT='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents';
if(process.argv.length!==2)throw Error('READ_ONLY_NO_ARGUMENTS');
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
if(!token)throw Error('GCLOUD_AUTH_REQUIRED');
async function read(path:string){
 const response=await fetch(ROOT+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});
 if(response.status===404)return null;
 if(!response.ok)throw Error('FIRESTORE_READ_FAILED_'+response.status);
 return response.json() as Promise<{fields:Record<string,unknown>}>;
}
function decode(v:any):any{
 if('stringValue'in v)return v.stringValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('booleanValue'in v)return v.booleanValue;
 if('nullValue'in v)return null;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 throw Error('UNEXPECTED_FIRESTORE_FIELD');
}
function unpack(doc:{fields:Record<string,unknown>}|null){
 if(!doc?.fields)throw Error('RECONCILED_CANDIDATE_MISSING');
 return Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)])) as Record<string,any>;
}
const path='/_migration_caixas_reconciled_pages/';
const manifest=unpack(await read(path+CANDIDATE+'_manifest'));
if(manifest.status!=='reconciled_candidate_not_authoritative'||
 manifest.sourceDigest!==SOURCE||manifest.candidateDigest!==CANDIDATE||
 manifest.baseCount!==41687||manifest.overlayCount!==877||manifest.overlayReceipts!==6||
 manifest.boxCount!==42564||manifest.pageCount!==20||
 !Array.isArray(manifest.pageHashes)||manifest.pageHashes.length!==20)
 throw Error('RECONCILED_CANDIDATE_MANIFEST_INVALID');
const pages:Record<string,unknown>[][]=[];
for(let i=0;i<manifest.pageCount;i++){
 const page=unpack(await read(path+CANDIDATE+'_'+String(i).padStart(3,'0')));
 if(page.candidateDigest!==CANDIDATE||page.sourceDigest!==SOURCE||
  page.pageIndex!==i||page.rowCount!==page.rows?.length||
  page.sha256!==manifest.pageHashes[i])
  throw Error('RECONCILED_CANDIDATE_PAGE_INVALID_'+i);
 pages.push(page.rows);
}
const plan=planReconciledBoxPromotion({
 sourceDigest:SOURCE,candidateDigest:CANDIDATE,baseRevision:manifest.baseRevision,
 overlayRevision:manifest.overlayRevision,overlayReceipts:manifest.overlayReceipts,
 boxCount:manifest.boxCount,pageHashes:manifest.pageHashes
},pages);
if(await read('/_operational_v1/caixas_base')!==null)throw Error('LEGACY_OPERATIONAL_BOX_PRESENT');
if(await read('/_operational_manifest_v2/caixas_base')!==null)throw Error('OPERATIONAL_BOX_MANIFEST_ALREADY_PRESENT');
console.log(JSON.stringify({result:'BOX_OPERATIONAL_PROMOTION_PLAN_VERIFIED',mode:'READ_ONLY',
 project:PROJECT,boxes:plan.boxCount,candidatePages:plan.sourcePages,
 operationalPages:plan.operationalPages,operationalBytes:plan.operationalBytes,
 candidateDigest:plan.candidateDigest,sourceFreshnessChecked:false,
 operationalPromoted:false,sharepointChanged:false,authorityReady:false}));
