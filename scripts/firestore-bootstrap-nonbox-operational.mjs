#!/usr/bin/env node
/** Cloud Shell bootstrap of non-box operational collections, create-only.
 * Does not activate boxes, dispatch SharePoint, or authorize deployment. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const project='cd-produtividade',digest='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
const root='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
const apply=process.argv.includes('--apply');
if(process.argv.slice(2).some(x=>x!=='--apply'))throw Error('UNKNOWN_ARGUMENT');
async function api(path,method='GET',body){
 const response=await fetch(root+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
 if(response.status===404)return null;
 if(!response.ok)throw Error('FIRESTORE_HTTP_'+response.status+'_'+path.split('?')[0]);
 return response.json();
}
function decode(v){
 if('stringValue'in v)return v.stringValue;
 if('integerValue'in v)return Number(v.integerValue);
 if('doubleValue'in v)return v.doubleValue;
 if('booleanValue'in v)return v.booleanValue;
 if('nullValue'in v)return null;
 if('timestampValue'in v)return v.timestampValue;
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 throw Error('UNSUPPORTED_FIRESTORE_TYPE');
}
function encode(v){
 if(v===null)return {nullValue:null};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number'&&Number.isSafeInteger(v))return {integerValue:String(v)};
 if(typeof v==='number'&&Number.isFinite(v))return {doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
 throw Error('UNSUPPORTED_OPERATIONAL_VALUE');
}
const marker=await api('/config/firestore_only_bootstrap_v1');
const markerVersion=Number(marker?.fields?.version?.integerValue);
const adminId=marker?.fields?.supervisorId?.stringValue;
if(!marker||markerVersion!==2||
 marker.fields?.origin?.stringValue!=='existing_supervisor_roster_v1'||
 typeof adminId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(adminId)||
 !/^[a-f0-9]{64}$/.test(marker.fields?.identityDigest?.stringValue||''))
 throw Error('ADMIN_BOOTSTRAP_NOT_READY');
const stage=await api('/_migration_caixas_immutable_pages/'+digest+'_manifest');
if(!stage||stage.fields?.status?.stringValue!=='staged_preliminary_not_authoritative'||
 Number(stage.fields?.rowCount?.integerValue)!==42143||
 Number(stage.fields?.pageCount?.integerValue)!==57)throw Error('BOX_STAGING_NOT_VERIFIED');
const supervisors=await api('/supervisores/'+encodeURIComponent(adminId));
if(!supervisors)throw Error('ADMIN_IDENTITY_CHANGED');
const admin=Object.fromEntries(Object.entries(supervisors.fields||{}).map(([k,v])=>[k,decode(v)]));
if(admin.id!==adminId||admin.role!=='administrador'||
 typeof admin.name!=='string'||!admin.name.trim()||
 typeof admin.email!=='string'||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(admin.email)||
 typeof admin.passwordHash!=='string'||!admin.passwordHash||
 typeof admin.passwordSalt!=='string'||!admin.passwordSalt)
 throw Error('ADMIN_IDENTITY_CHANGED');
const digestActual=createHash('sha256').update(JSON.stringify([
 'existing_supervisor_roster_v1',admin.id,admin.name,
 admin.email.trim().toLowerCase(),admin.role,admin.passwordHash,admin.passwordSalt
])).digest('hex');
if(digestActual!==marker.fields.identityDigest.stringValue)throw Error('ADMIN_IDENTITY_DIGEST_CHANGED');
const excluded=new Set(['caixas_base','separadores']);
const collections=['separadores','lancamentos','caixas_base','reinicios_produtividade','tempos_operacao',
 'tempos_ociosos','confirmacoes_lancamentos','estados_atividade','auditorias_retiradas','indices_deduplicacao'];
const target=collections.filter(x=>!excluded.has(x));
const present=[];
for(const name of collections){
 const doc=await api('/_operational_v1/'+name);
 if(doc){
  const revision=Number(doc.fields?.revision?.integerValue);
  if(!Number.isSafeInteger(revision)||revision<0||!doc.fields?.rows?.arrayValue)throw Error('EXISTING_OPERATIONAL_INVALID_'+name);
  present.push(name);
 }
}
if(present.includes('caixas_base'))throw Error('BOXES_ALREADY_OPERATIONAL_REQUIRES_REVIEW');
if(present.includes('separadores'))throw Error('SEPARADORES_ALREADY_OPERATIONAL_REQUIRES_REVIEW');
const source=[];let cursor='';
do{
 const params=new URLSearchParams({pageSize:'100'});
 if(cursor)params.set('pageToken',cursor);
 const page=await api('/separadores?'+params);
 for(const d of page?.documents||[]){
  const row=Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,decode(v)]));
  const id=d.name.split('/').pop();
  if(typeof row.id!=='string'||row.id!==id)throw Error('SEPARADOR_IDENTITY_MISMATCH');
  source.push(row);
 }
 cursor=page?.nextPageToken||'';
}while(cursor);
if(source.length!==19||new Set(source.map(x=>x.id)).size!==19)throw Error('SEPARADOR_ROSTER_CHANGED');
const writes=[];
for(const name of target.filter(x=>!present.includes(x))){
 writes.push({update:{name:'projects/'+project+'/databases/(default)/documents/_operational_v1/'+name,
  fields:{revision:encode(0),rows:encode([])}},currentDocument:{exists:false}});
}
writes.push({update:{name:'projects/'+project+'/databases/(default)/documents/_operational_v1/separadores',
 fields:{revision:encode(0),rows:encode(source)}},currentDocument:{exists:false}});
console.log(JSON.stringify({phase:'validated',mode:apply?'APPLY':'DRY_RUN',project,
 operationalToCreate:writes.map(x=>x.update.name.split('/').pop()),existingUnchanged:present,
 separadores:source.length,boxesPromoted:false,sharepointChanged:false,ready:false}));
if(!apply)process.exit(0);
if(writes.length>0)await api(':commit','POST',{writes});
console.log(JSON.stringify({result:'NON_BOX_OPERATIONAL_BOOTSTRAP_CREATED',
 created:writes.length,separadores:source.length,boxesPromoted:false,
 sharepointChanged:false,ready:false}));
