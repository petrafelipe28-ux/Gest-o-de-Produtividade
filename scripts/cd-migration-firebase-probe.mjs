// Isolated probe. No Redis, no writes, no old Firebase config, no server startup.
const project='cd-produtividade', database='(default)', expectedUid='PLBc4nourMW6OsxipJWzVPop3Qg2';
const path='https://firestore.googleapis.com/v1/projects/'+project+'/databases/'+database+'/documents/config/caixas_base_revision';
async function probe(env,request=fetch){
 const key=env.CD_MIGRATION_FIREBASE_API_KEY?.trim();
 const email=env.CD_MIGRATION_FIREBASE_EMAIL?.trim();
 const password=env.CD_MIGRATION_FIREBASE_PASSWORD;
 if(!key||!email||!password)throw Error('missing_credentials');
 const call=(url,options)=>request(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
 const auth=await call('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(key),{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})
 });
 if(!auth.ok)throw Error('auth_http_'+auth.status);
 const result=await auth.json();
 if(result.localId!==expectedUid||typeof result.idToken!=='string')throw Error('unexpected_uid');
 const claims=JSON.parse(Buffer.from(result.idToken.split('.')[1],'base64url').toString('utf8'));
 if(claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project||claims.sub!==expectedUid)throw Error('unexpected_project');
 const allowed=await call(path,{headers:{Authorization:'Bearer '+result.idToken}});
 if(![200,404].includes(allowed.status))throw Error('firestore_http_'+allowed.status);
 // A denied anonymous GET does not read a document for the client.
 const denied=await call(path,{});
 if(![401,403].includes(denied.status))throw Error('anonymous_access_not_denied_'+denied.status);
 return {project,database,uidVerified:true,authorizedReadStatus:allowed.status,anonymousDenied:true,writes:0,authorizedGetAttempts:1};
}
async function main(){
 if(process.argv.includes('--self-test')){
  const env={CD_MIGRATION_FIREBASE_API_KEY:'fake',CD_MIGRATION_FIREBASE_EMAIL:'test@example.com',CD_MIGRATION_FIREBASE_PASSWORD:'fake'};
  const token='x.'+Buffer.from(JSON.stringify({aud:project,iss:'https://securetoken.google.com/'+project,sub:expectedUid})).toString('base64url')+'.x';
  let calls=0;
  const mock=async()=>{calls++;return calls===1?{ok:true,json:async()=>({localId:expectedUid,idToken:token})}:{status:calls===2?404:403};};
  const report=await probe(env,mock);
  if(calls!==3||!report.anonymousDenied||report.writes!==0)throw Error('self_test_failed');
  calls=0;let rejected=false;
  try{await probe(env,async()=>{calls++;return {ok:true,json:async()=>({localId:'wrong',idToken:token})};});}catch{rejected=true;}
  if(!rejected||calls!==1)throw Error('uid_test_failed');
  console.log('Self-test OK (synthetic, zero network).');return;
 }
 if(!process.argv.includes('--probe')){console.log('Use --self-test (offline) ou --probe (uma tentativa autenticada de leitura).');return;}
 console.log(JSON.stringify(await probe(process.env),null,2));
}
main().catch(e=>{const code=String(e?.message||'');console.error(/^(missing_credentials|auth_http_\d+|unexpected_uid|unexpected_project|firestore_http_\d+|anonymous_access_not_denied_\d+|self_test_failed|uid_test_failed)$/.test(code)?code:'probe_failed');process.exitCode=1;});
