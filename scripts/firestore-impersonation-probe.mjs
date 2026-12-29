import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const project='cd-produtividade';
const principal='firestore-auditoria-ro@cd-produtividade.iam.gserviceaccount.com';
const account='petrafelipe28@gmail.com';
const url=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/supervisores?pageSize=1&mask.fieldPaths=id`;
const aggregationUrl=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:runAggregationQuery`;
const collections=['supervisores','separadores','lancamentos','tempos_ociosos','tempos_operacao','reinicios_produtividade',
 '_operational_v1','_migration_caixas_stage','_migration_compact_caixas','_migration_operational_archive',
 '_migration_receipts','_canonical_caixas_snapshots','_launch_snapshots','config'];

/** Auth check or one bounded read. The credential and document payload never leave this function. */
export async function probe({mode,tokenProvider,request,now=()=>new Date()}){
 if(!['auth','sample','inventory'].includes(mode))throw Error('MODO_INVALIDO');
 const token=await tokenProvider();
 if(typeof token!=='string'||!token.trim()||/[\r\n]/.test(token.trim()))throw Error('IMPERSONACAO_FALHOU');
 if(mode==='auth')return {status:'AUTENTICACAO_OK',principal,project,readRequests:0};
 if(mode==='inventory'){
  const counts={};
  for(const collection of collections){
   const body=JSON.stringify({structuredAggregationQuery:{structuredQuery:{from:[{collectionId:collection}]},aggregations:[{alias:'n',count:{}}]}});
   const response=await request(aggregationUrl,{method:'POST',headers:{Authorization:`Bearer ${token.trim()}`,'Content-Type':'application/json'},body,redirect:'error',signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw Error('LEITURA_FIRESTORE_FALHOU_'+response.status);
   const result=await response.json(),value=result?.[0]?.result?.aggregateFields?.n?.integerValue;
   if(typeof value!=='string'||!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value)))throw Error('RESPOSTA_INVALIDA');
   counts[collection]=Number(value);
  }
  return {status:'CONTAGENS_OK',principal,project,database:'(default)',at:now().toISOString(),
   scope:'top_level_documents_only_not_atomic',counts,readRequests:collections.length,writes:0};
 }
 const response=await request(url,{method:'GET',headers:{Authorization:`Bearer ${token.trim()}`},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('LEITURA_FIRESTORE_FALHOU_'+response.status);
 const body=await response.json();
 if(!body||typeof body!=='object'||(body.documents!==undefined&&!Array.isArray(body.documents))||
    (body.documents?.length??0)>1)throw Error('RESPOSTA_INVALIDA');
 return {status:'LEITURA_OK',principal,project,database:'(default)',collection:'supervisores',
  documentsReturned:body.documents?.length??0,scope:'first_page_only_not_a_count',at:now().toISOString(),readRequests:1,writes:0};
}
function getToken(){
 const result=spawnSync('gcloud',['auth','print-access-token',`--account=${account}`,
  `--impersonate-service-account=${principal}`,`--project=${project}`,'--quiet'],
  {encoding:'utf8',maxBuffer:32768,timeout:30000,windowsHide:true});
 if(result.error||result.status!==0)throw Error('IMPERSONACAO_FALHOU');
 return result.stdout.trim();
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==1||!['--check-auth','--sample','--inventory'].includes(args[0]))throw Error('MODO_INVALIDO');
 const report=await probe({mode:args[0]==='--sample'?'sample':args[0]==='--inventory'?'inventory':'auth',tokenProvider:getToken,request:fetch});
 console.log(JSON.stringify(report));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(error=>{const code=String(error?.message||'');console.error(/^(MODO_INVALIDO|IMPERSONACAO_FALHOU|RESPOSTA_INVALIDA|LEITURA_FIRESTORE_FALHOU_\d{3})$/.test(code)?code:'SONDAGEM_FALHOU');process.exitCode=1;});
