#!/usr/bin/env node
/**
 * Link an existing Firestore administrator to the fresh-bootstrap marker.
 * Cloud Shell: node scripts/firestore-link-existing-admin.mjs --admin-id=ID
 * Add --apply only after reviewing DRY_RUN. Never creates/edits supervisor docs.
 */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const PROJECT='cd-produtividade',DB='(default)';
const PATH=`projects/${PROJECT}/databases/${DB}/documents`;
const ROOT=`https://firestore.googleapis.com/v1/${PATH}`;
const values=process.argv.filter(x=>x.startsWith('--admin-id='));
const adminId=values[0]?.slice('--admin-id='.length);
const apply=process.argv.includes('--apply');
if(values.length!==1||!adminId||!/^[A-Za-z0-9_-]{1,128}$/.test(adminId))
 throw Error('Informe --admin-id=ID valido; nao informe senha nem token.');
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
if(!token)throw Error('gcloud sem credencial');
async function api(path,options={}){
 const response=await fetch(ROOT+path,{...options,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(45000)});
 const result=await response.json().catch(()=>null);
 if(response.status===404)return null;
 if(!response.ok)throw Error(`Firestore HTTP ${response.status} (${result?.error?.status||'unknown'})`);
 return result;
}
function decode(value){
 if('stringValue'in value)return value.stringValue;
 if('integerValue'in value)return Number(value.integerValue);
 if('booleanValue'in value)return value.booleanValue;
 if('nullValue'in value)return null;
 if('doubleValue'in value)return value.doubleValue;
 if('arrayValue'in value)return (value.arrayValue.values||[]).map(decode);
 if('mapValue'in value)return Object.fromEntries(Object.entries(value.mapValue.fields||{}).map(([key,val])=>[key,decode(val)]));
 throw Error('Firestore tipo de campo nao permitido');
}
const fields=doc=>Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[k,decode(v)]));
const valid=row=>row&&row.role==='administrador'&&typeof row.id==='string'&&
 typeof row.name==='string'&&!!row.name.trim()&&
 typeof row.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)&&
 typeof row.passwordHash==='string'&&!!row.passwordHash&&
 typeof row.passwordSalt==='string'&&!!row.passwordSalt;
function digest(row){
 return createHash('sha256').update(JSON.stringify(['existing_supervisor_roster_v1',
 row.id,row.name,row.email.trim().toLowerCase(),row.role,row.passwordHash,row.passwordSalt])).digest('hex');
}
const [adminDoc,oldMarker]=await Promise.all([
 api('/supervisores/'+encodeURIComponent(adminId)),api('/config/firestore_only_bootstrap_v1')
]);
if(!adminDoc||!adminDoc.name.endsWith('/'+adminId))throw Error('ADMIN_NOT_FOUND');
const admin=fields(adminDoc);
if(!valid(admin)||admin.id!==adminId)throw Error('ADMIN_IDENTITY_INVALID');
const expected={version:2,supervisorId:adminId,origin:'existing_supervisor_roster_v1',identityDigest:digest(admin)};
if(oldMarker){
 const prior=fields(oldMarker);
 if(JSON.stringify(prior)!==JSON.stringify(expected))throw Error('BOOTSTRAP_MARKER_CONFLICT');
 console.log(JSON.stringify({status:'ALREADY_LINKED',project:PROJECT,adminId,supervisorsChanged:0}));
 process.exit(0);
}
// Full roster scan, read-only: a partial/duplicated roster must never authorize bootstrap.
const roster=[],seenIds=new Set(),seenEmails=new Set();
let pageToken='';
do{
 const params=new URLSearchParams({pageSize:'100'});
 if(pageToken)params.set('pageToken',pageToken);
 const batch=await api('/supervisores?'+params.toString());
 for(const d of batch?.documents||[]){
  const item=fields(d),id=d.name.split('/').pop(),email=String(item.email||'').trim().toLowerCase();
  if(item.id!==id||!id||!email||seenIds.has(id)||seenEmails.has(email)||
     typeof item.passwordHash!=='string'||!item.passwordHash||
     typeof item.passwordSalt!=='string'||!item.passwordSalt)throw Error('SUPERVISOR_ROSTER_INCONSISTENT');
  seenIds.add(id);seenEmails.add(email);roster.push(item);
 }
 pageToken=batch?.nextPageToken||'';
}while(pageToken);
if(!roster.some(row=>row.id===adminId))throw Error('ADMIN_NOT_IN_ROSTER');
console.log(JSON.stringify({phase:'validated',project:PROJECT,supervisors:roster.length,adminId,mode:apply?'APPLY':'DRY_RUN',supervisorsChanged:0}));
if(!apply){console.log('Somente leitura. Execute novamente com --apply para criar exclusivamente o marcador.');process.exit(0);}
const encoded={fields:{
 version:{integerValue:'2'},supervisorId:{stringValue:adminId},
 origin:{stringValue:expected.origin},identityDigest:{stringValue:expected.identityDigest}
}};
const response=await api(':commit',{method:'POST',body:JSON.stringify({writes:[{
 update:{name:`${PATH}/config/firestore_only_bootstrap_v1`,...encoded},
 currentDocument:{exists:false}
}]})});
if(!response?.writeResults?.length)throw Error('BOOTSTRAP_COMMIT_NOT_CONFIRMED');
console.log(JSON.stringify({status:'MARKER_CREATED',project:PROJECT,adminId,supervisorsChanged:0}));
