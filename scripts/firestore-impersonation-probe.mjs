import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const project='cd-produtividade';
const principal='firestore-auditoria-ro@cd-produtividade.iam.gserviceaccount.com';
const account='petrafelipe28@gmail.com';
const url=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/supervisores?pageSize=1&mask.fieldPaths=id`;
const aggregationUrl=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:runAggregationQuery`;
const documentBase=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/`;
const collections=['supervisores','separadores','lancamentos','tempos_ociosos','tempos_operacao','reinicios_produtividade',
 '_operational_v1','_migration_caixas_stage','_migration_compact_caixas','_migration_operational_archive',
 '_migration_receipts','_canonical_caixas_snapshots','_launch_snapshots','config'];

/** Auth check or one bounded read. The credential and document payload never leave this function. */
export async function probe({mode,tokenProvider,request,now=()=>new Date()}){
 if(!['auth','sample','inventory','staging','roster'].includes(mode))throw Error('MODO_INVALIDO');
 const token=await tokenProvider();
 if(typeof token!=='string'||!token.trim()||/[\r\n]/.test(token.trim()))throw Error('IMPERSONACAO_FALHOU');
 if(mode==='auth')return {status:'AUTENTICACAO_OK',principal,project,readRequests:0};
 if(mode==='staging')return verifyStaging(token.trim(),request,now);
 if(mode==='roster')return verifyRosters(token.trim(),request,now);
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
const sha256=raw=>createHash('sha256').update(raw).digest('hex');
const s=(fields,key)=>fields?.[key]?.stringValue;
const n=(fields,key)=>{
 const value=fields?.[key]?.integerValue;
 if(typeof value!=='string'||!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value)))throw Error('STAGING_INVALIDO');
 return Number(value);
};
async function verifyRosters(token,request,now){
 const definitions=[
  {collection:'supervisores',fields:['id','name','email','role']},
  {collection:'separadores',fields:['id','nome','ativo']}
 ];
 const totals={};let reads=0;
 for(const definition of definitions){
  const ids=new Set(),emails=new Set();let next='',pages=0,total=0,invalid=0,duplicateEmails=0;
  do{
   if(++pages>10)throw Error('CADASTRO_LIMITE');
   const mask=definition.fields.map(field=>'mask.fieldPaths='+encodeURIComponent(field)).join('&');
   const query=`${definition.collection}?pageSize=100&${mask}`+(next?'&pageToken='+encodeURIComponent(next):'');
   const response=await request(documentBase+query,{method:'GET',headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(30000)});reads++;
   if(!response.ok)throw Error('LEITURA_FIRESTORE_FALHOU_'+response.status);
   const body=await response.json(),documents=body?.documents??[];
   if(!Array.isArray(documents)||documents.length>100||typeof (body?.nextPageToken??'')!=='string')throw Error('CADASTRO_RESPOSTA_INVALIDA');
   for(const doc of documents){
    const fields=doc?.fields,pathId=typeof doc?.name==='string'?doc.name.split('/').at(-1):'',id=s(fields,'id');
    let valid=!!pathId&&typeof id==='string'&&id===pathId&&!ids.has(id);ids.add(id);
    if(definition.collection==='supervisores'){
     const email=s(fields,'email'),name=s(fields,'name'),role=s(fields,'role');
     valid=valid&&typeof email==='string'&&!!email.trim()&&typeof name==='string'&&!!name.trim()&&typeof role==='string'&&!!role.trim();
     if(typeof email==='string'&&email.trim()){const key=email.trim().toLowerCase();if(emails.has(key))duplicateEmails++;emails.add(key);}
    }else valid=valid&&typeof s(fields,'nome')==='string'&&!!s(fields,'nome').trim()&&typeof fields?.ativo?.booleanValue==='boolean';
    if(!valid)invalid++;total++;
   }
   next=body.nextPageToken??'';
  }while(next);
  totals[definition.collection]={documents:total,invalid,duplicateEmails,pages};
 }
 return {status:'CADASTROS_DIAGNOSTICADOS',principal,project,database:'(default)',at:now().toISOString(),
  collections:totals,scope:'masked_fields_single_pass_not_atomic',identityProvider:'not_checked',credentials:'not_read',readRequests:reads,writes:0};
}
async function verifyStaging(token,request,now){
 let reads=0;
 async function get(path){
  if(++reads>364)throw Error('STAGING_LIMITE');
  const response=await request(documentBase+path,{method:'GET',headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('LEITURA_FIRESTORE_FALHOU_'+response.status);
  return response.json();
 }
 async function findManifest(collection,status){
  const list=await get(`${collection}?pageSize=100&mask.fieldPaths=status&mask.fieldPaths=parts&mask.fieldPaths=count&mask.fieldPaths=baseCount&mask.fieldPaths=overlayCount&mask.fieldPaths=source&mask.fieldPaths=format&mask.fieldPaths=digest`);
  if(!Array.isArray(list.documents)||list.nextPageToken||list.documents.length>100)throw Error('STAGING_MANIFESTO_INVALIDO');
  const matches=list.documents.filter(doc=>s(doc.fields,'status')===status);
  if(matches.length!==1)throw Error('STAGING_MANIFESTO_INVALIDO');
  const doc=matches[0],id=typeof doc.name==='string'?doc.name.split('/').at(-1):'';
  if(!/^[a-f0-9]{64}$/.test(id)||s(doc.fields,'digest')!==id)throw Error('STAGING_MANIFESTO_INVALIDO');
  const parts=n(doc.fields,'parts');if(parts<1||parts>180)throw Error('STAGING_MANIFESTO_INVALIDO');
  return {id,fields:doc.fields,parts};
 }
 const compact=await findManifest('_migration_compact_caixas','preliminary_verified');
 const count=n(compact.fields,'count'),baseCount=n(compact.fields,'baseCount'),overlayCount=n(compact.fields,'overlayCount');
 if(count<1||count>500000||baseCount+overlayCount!==count||s(compact.fields,'source')!=='redis_durable_plus_additive_overlay')throw Error('STAGING_MANIFESTO_INVALIDO');
 const ids=new Set(),codes=new Set();let total=0,base=0,overlay=0,previous='',compactBytes=0;
 for(let i=0;i<compact.parts;i++){
  const doc=await get(`_migration_compact_caixas/${compact.id}-p${i}`),fields=doc.fields,raw=s(fields,'payload');
  if(typeof raw!=='string'||Buffer.byteLength(raw)>350000||sha256(raw)!==s(fields,'checksum')||n(fields,'index')!==i||s(fields,'snapshot')!==compact.id)throw Error('STAGING_PARTE_INVALIDA');
  const items=JSON.parse(raw),declared=n(fields,'count');
  if(!Array.isArray(items)||items.length!==declared||declared<1||declared>750)throw Error('STAGING_PARTE_INVALIDA');
  compactBytes+=Buffer.byteLength(raw);if(compactBytes>64000000)throw Error('STAGING_LIMITE');
  for(const item of items){
   const row=item?.row,code=typeof row?.caixa==='string'?row.caixa.trim().toUpperCase():'';
   if(!row||typeof row.id!=='string'||!row.id||!code||typeof row.pedido!=='string'||!row.pedido.trim()||!Number.isSafeInteger(row.itens)||row.itens<1||!['base','overlay'].includes(item.kind)||ids.has(row.id)||codes.has(code)||(previous&&previous>=row.id)||(row.data_captacao!=null&&(typeof row.data_captacao!=='string'||!Number.isFinite(Date.parse(row.data_captacao)))))throw Error('STAGING_REGISTRO_INVALIDO');
   ids.add(row.id);codes.add(code);previous=row.id;total++;if(item.kind==='base')base++;else overlay++;
  }
 }
 if(total!==count||base!==baseCount||overlay!==overlayCount)throw Error('STAGING_CONTAGEM_DIVERGENTE');
 const archive=await findManifest('_migration_operational_archive','preliminary_not_canonical');
 if(s(archive.fields,'format')!=='operational-preliminary-v1')throw Error('STAGING_MANIFESTO_INVALIDO');
 const root=createHash('sha256');let encryptedBytes=0;
 for(let i=0;i<archive.parts;i++){
  const doc=await get(`_migration_operational_archive/${archive.id}-p${i}`),fields=doc.fields,raw=s(fields,'payload');
  if(typeof raw!=='string'||raw.length<1||Buffer.byteLength(raw)>300000||n(fields,'index')!==i||sha256(raw)!==s(fields,'checksum'))throw Error('STAGING_PARTE_INVALIDA');
  root.update(raw);encryptedBytes+=Buffer.byteLength(raw);if(encryptedBytes>54000000)throw Error('STAGING_LIMITE');
 }
 if(root.digest('hex')!==archive.id)throw Error('STAGING_CHECKSUM_DIVERGENTE');
 return {status:'STAGING_VERIFICADO_PARCIAL',principal,project,database:'(default)',at:now().toISOString(),
  compact:{parts:compact.parts,declaredCount:count,verifiedRows:total,baseRows:base,overlayRows:overlay,partChecksums:'verified',rootCommitment:'not_verified_overlay_receipts_missing'},
  archive:{parts:archive.parts,partChecksums:'verified',encryptedDigest:'verified',decryption:'not_performed',content:'not_verified'},
  consistency:'single_pass_not_atomic',readRequests:reads,writes:0};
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
 if(args.length!==1||!['--check-auth','--sample','--inventory','--verify-staging','--verify-rosters'].includes(args[0]))throw Error('MODO_INVALIDO');
 const report=await probe({mode:args[0]==='--sample'?'sample':args[0]==='--inventory'?'inventory':args[0]==='--verify-staging'?'staging':args[0]==='--verify-rosters'?'roster':'auth',tokenProvider:getToken,request:fetch});
 console.log(JSON.stringify(report));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(error=>{const code=String(error?.message||'');console.error(/^(MODO_INVALIDO|IMPERSONACAO_FALHOU|RESPOSTA_INVALIDA|STAGING_[A-Z_]+|CADASTRO_[A-Z_]+|LEITURA_FIRESTORE_FALHOU_\d{3})$/.test(code)?code:'SONDAGEM_FALHOU');process.exitCode=1;});
