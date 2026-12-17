// Synthetic canary only: one create, read, conditional update, reread, delete.
import {randomUUID} from 'node:crypto';
const project='cd-produtividade', uid='PLBc4nourMW6OsxipJWzVPop3Qg2';
const root='projects/'+project+'/databases/(default)/documents';
const base='https://firestore.googleapis.com/v1/'+root;
async function check(env,request=fetch){
 const key=env.CD_MIGRATION_FIREBASE_API_KEY,email=env.CD_MIGRATION_FIREBASE_EMAIL,password=env.CD_MIGRATION_FIREBASE_PASSWORD;
 if(!key||!email||!password)throw Error('missing_credentials');
 const send=(url,options)=>request(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
 const auth=await send('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 if(!auth.ok)throw Error('auth_failed');
 const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));
 if(a.localId!==uid||claims.sub!==uid||claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project)throw Error('identity_mismatch');
 const id='probe-'+randomUUID(),name=root+'/_migration_checks/'+id;
 const fields={kind:{stringValue:'synthetic-migration-test'},nonce:{stringValue:id}};
 const headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'};
 const commit=async write=>send(base+':commit',{method:'POST',headers,body:JSON.stringify({writes:[write]})});
 let time;
 try {
  const r=await commit({update:{name,fields},currentDocument:{exists:false}});
  if(!r.ok)throw Error('create_not_confirmed');
  time=(await r.json()).writeResults?.[0]?.updateTime;
  if(!time)throw Error('create_not_confirmed');
  const get=await send(base+'/_migration_checks/'+id,{headers});
  if(!get.ok)throw Error('read_failed');
  const doc=await get.json();
  if(doc.name!==name||doc.updateTime!==time||doc.fields?.nonce?.stringValue!==id||doc.fields?.kind?.stringValue!==fields.kind.stringValue)throw Error('read_mismatch');
  const updatedFields={...fields,status:{stringValue:'updated'}};
  const u=await commit({update:{name,fields:updatedFields},currentDocument:{updateTime:time}});
  if(!u.ok)throw Error('update_not_confirmed');
  time=(await u.json()).writeResults?.[0]?.updateTime;
  if(!time)throw Error('update_not_confirmed');
  const verify=await send(base+'/_migration_checks/'+id,{headers});
  if(!verify.ok)throw Error('updated_read_failed');
  const updated=await verify.json();
  if(updated.name!==name||updated.updateTime!==time||updated.fields?.nonce?.stringValue!==id||updated.fields?.status?.stringValue!=='updated')throw Error('updated_read_mismatch');
  const d=await commit({delete:name,currentDocument:{updateTime:time}});
  if(!d.ok)throw Error('cleanup_not_confirmed');
  console.log(JSON.stringify({project,uidVerified:true,createConfirmed:true,readVerified:true,updateConfirmed:true,updatedReadVerified:true,deleteConfirmed:true,createAttempts:1,readAttempts:2,updateAttempts:1,deleteAttempts:1,redisCommands:0}));
 }catch(e){console.error(JSON.stringify({status:'not_verified',syntheticDocument:'_migration_checks/'+id,cleanupMayBeRequired:true,reason:['create_not_confirmed','read_failed','read_mismatch','update_not_confirmed','updated_read_failed','updated_read_mismatch','cleanup_not_confirmed'].includes(e.message)?e.message:'request_uncertain'}));throw Error('canary_failed');}
}
if(process.argv.includes('--canary')){
 check(process.env).catch(()=>{console.error('Canary failed; no automatic retries.');process.exitCode=1;});
}else{console.log('No network: pass --canary to run the isolated synthetic write check.');}
