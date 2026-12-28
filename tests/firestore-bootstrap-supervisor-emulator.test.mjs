import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {readFile} from 'node:fs/promises';
import {collection,getDocsFromServer,doc,getDocFromServer} from 'firebase/firestore';
const active=process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:18082'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:19099';
test('bootstrap CLI creates one supervisor, handles retries and rejects different identities',{skip:!active,timeout:30000},async()=>{
 const uid='PLBc4nourMW6OsxipJWzVPop3Qg2',projectId='demo-cd-validation';
 const env=await initializeTestEnvironment({projectId,firestore:{rules:await readFile('firestore.rules','utf8')}});
 try{
  await env.clearFirestore();
  const seeded=await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/projects/demo-cd-validation/accounts',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer owner'},body:JSON.stringify({email:'backend-synthetic@example.com',password:'synthetic-password-2026',localId:uid})});
  if(!seeded.ok){const body=await seeded.json();assert.match(body.error?.message||'',/DUPLICATE_LOCAL_ID|EMAIL_EXISTS/);}
  const vars={...process.env,FIRESTORE_BOOTSTRAP_PROJECT:projectId,CD_BOOTSTRAP_NAME:'Supervisor Sintético',CD_BOOTSTRAP_EMAIL:'supervisor-synthetic@example.com',CD_BOOTSTRAP_PASSWORD:'synthetic-supervisor-password',CD_BOOTSTRAP_BACKEND_EMAIL:'backend-synthetic@example.com',CD_BOOTSTRAP_BACKEND_PASSWORD:'synthetic-password-2026'};
  const run=patch=>new Promise((resolve,reject)=>{const c=spawn(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/firestore-bootstrap-supervisor.ts'],{env:{...vars,...patch},windowsHide:true});let stdout='',stderr='';c.stdout.on('data',b=>stdout+=b);c.stderr.on('data',b=>stderr+=b);c.on('error',reject);c.on('close',status=>resolve({status,stdout,stderr}));});
  const results=await Promise.all([run({}),run({})]);assert(results.every(r=>r.status===0));
  assert.deepEqual(results.map(r=>JSON.parse(r.stdout).status).sort(),['already_initialized','created']);
  const db=env.authenticatedContext(uid).firestore(),rows=await getDocsFromServer(collection(db,'supervisores'));
  assert.equal(rows.size,1);assert.equal(rows.docs[0].data().role,'administrador');
  assert.equal((await getDocFromServer(doc(db,'config','firestore_only_bootstrap_v1'))).exists(),true);
  const conflict=await run({CD_BOOTSTRAP_EMAIL:'different-synthetic@example.com'});assert.equal(conflict.status,1);assert.match(conflict.stderr,/bootstrap_already_completed/);
  const blocked=await run({FIRESTORE_BOOTSTRAP_PROJECT:'cd-produtividade'});assert.equal(blocked.status,1);assert.match(blocked.stderr,/emulator_required/);
 }finally{await env.cleanup();}
});
