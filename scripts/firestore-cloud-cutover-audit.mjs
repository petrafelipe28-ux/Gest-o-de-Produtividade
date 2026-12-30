#!/usr/bin/env node
/** Cloud Shell read-only cutover inventory. No secrets/rows are printed.
 * Does not authorize deployment. No Firestore writes are performed. */
import {execFileSync} from 'node:child_process';
const OPERATIONAL_COLLECTIONS=['separadores','lancamentos','caixas_base','reinicios_produtividade','tempos_operacao','tempos_ociosos','confirmacoes_lancamentos','estados_atividade','auditorias_retiradas','indices_deduplicacao'];
const project='cd-produtividade',database='(default)';
const base=`https://firestore.googleapis.com/v1/projects/${project}/databases/${encodeURIComponent(database)}/documents`;
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
if(!token)throw Error('CLOUD_AUTH_REQUIRED');
let reads=0;
async function call(path,body){
 reads++;
 const res=await fetch(base+path,{
  method:body?'POST':'GET',
  headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)
 });
 if(res.status===404)return null;
 if(!res.ok)throw Error(`FIRESTORE_READ_HTTP_${res.status}`);
 return res.json();
}
const flags=[];
const operational=[];
for(const name of OPERATIONAL_COLLECTIONS){
 const result=await call('/_operational_v1/'+encodeURIComponent(name));
 if(!result){operational.push({collection:name,present:false});flags.push('MISSING_OPERATIONAL_'+name.toUpperCase());continue;}
 const revision=Number(result.fields?.revision?.integerValue);
 const rows=result.fields?.rows?.arrayValue?.values||[];
 if(!Number.isSafeInteger(revision)||revision<0||!Array.isArray(rows)){
  flags.push('INVALID_OPERATIONAL_'+name.toUpperCase());
  operational.push({collection:name,present:true,valid:false});
  continue;
 }
 operational.push({collection:name,present:true,valid:true,revision,count:rows.length});
 if(name==='caixas_base'&&rows.length===0)flags.push('BOXES_NOT_POPULATED');
}
// Inventory immutable preliminary box archives; this is NOT canonical box authority.
const candidates=[];
let cursor='';
do{
 const params=new URLSearchParams({pageSize:'100'});
 for(const field of ['status','count','parts','digest'])params.append('mask.fieldPaths',field);
 if(cursor)params.set('pageToken',cursor);
 const page=await call('/_migration_compact_caixas?'+params.toString());
 for(const doc of page?.documents||[]){
  if(doc.fields?.status?.stringValue!=='preliminary_verified')continue;
  const count=Number(doc.fields?.count?.integerValue),parts=Number(doc.fields?.parts?.integerValue);
  if(Number.isSafeInteger(count)&&count>0&&Number.isSafeInteger(parts)&&parts>0)
   candidates.push({count,parts,source:'preliminary_backup_not_canonical'});
 }
 cursor=page?.nextPageToken||'';
}while(cursor&&candidates.length<10);
const marker=await call('/config/firestore_only_bootstrap_v1');
if(!marker)flags.push('BOOTSTRAP_MARKER_MISSING');
else if(![1,2].includes(Number(marker.fields?.version?.integerValue)))flags.push('BOOTSTRAP_MARKER_INVALID');
const parsed=await call(':runAggregationQuery',{structuredAggregationQuery:{
 aggregations:[{count:{},alias:'pending'}],
 structuredQuery:{from:[{collectionId:'_sharepoint_outbox'}]}
}});
const aggregations=Array.isArray(parsed)?parsed:[parsed];
const pending=Number(aggregations.find(x=>x?.result?.aggregateFields?.pending)?.result.aggregateFields.pending?.integerValue);
if(!Number.isSafeInteger(pending)||pending<5614)flags.push('SHAREPOINT_OUTBOX_UNVERIFIED');
const output={project,database,mode:'READ_ONLY',ready:false,operational,
 bootstrapMarker:{present:!!marker,version:marker?Number(marker.fields?.version?.integerValue):null},
 sharepointOutboxCount:Number.isSafeInteger(pending)?pending:null,
 baseCaixasReady:operational.some(x=>x.collection==='caixas_base'&&x.valid&&x.count>0),
 preliminaryBoxCandidates:candidates,
 staticGuardsRemaining:true,
 blockers:flags,reads};
console.log(JSON.stringify(output,null,2));
if(flags.length)process.exitCode=2;
