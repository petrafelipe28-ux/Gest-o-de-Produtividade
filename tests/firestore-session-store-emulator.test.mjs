import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,disableNetwork,enableNetwork} from 'firebase/firestore';

test('Firestore sessions handle creation, concurrent collision, expiry, revocation and outages',
 {skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082',timeout:30000},async()=>{
 const dir=await mkdtemp(join(process.cwd(),'tests','.firestore-sessions-'));
 let env;
 try{
  const compiled=await build({entryPoints:['server/firestoreSessionStore.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'emulator-boundary',setup(b){
   b.onLoad({filter:/server[\\/]firebase\.ts$/},()=>({loader:'js',contents:'export const getFirestoreDb=()=>globalThis.__sessionTestDb;'}));
   b.onLoad({filter:/server[\\/]firestoreBudget\.ts$/},()=>({loader:'js',contents:"export * from 'firebase/firestore';"}));
  }}]});
  const file=join(dir,'store.mjs');await writeFile(file,compiled.outputFiles[0].text);
  const {createFirestoreSessionStore}=await import(pathToFileURL(file).href);
  env=await initializeTestEnvironment({projectId:'demo-cd-sessions',firestore:{rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }"}});
  await env.clearFirestore();const db=env.unauthenticatedContext().firestore();globalThis.__sessionTestDb=db;
  const store=createFirestoreSessionStore(),id='A'.repeat(43),key='cd:sessions:v1:'+id,now=Date.now();
  const raw=JSON.stringify({userId:'synthetic',credentialVersion:'synthetic',issuedAt:now,lastActivity:now});
  assert.deepEqual((await Promise.all([store.set(key,raw,60),store.set(key,raw,60)])).sort(),[false,true]);
  assert.equal(JSON.parse(await store.get(key)).userId,'synthetic');
  assert.equal(await store.set(key,raw,60,true),true);
  const restarted=createFirestoreSessionStore();assert.equal(JSON.parse(await restarted.get(key)).userId,'synthetic');
  await restarted.del(key);assert.equal(await store.get(key),null);assert.equal(await store.set(key,raw,60,true),false);
  const expired='B'.repeat(43),expiredKey='cd:sessions:v1:'+expired;
  await setDoc(doc(db,'_sessions',expired),{...JSON.parse(raw),expiresAt:now-1});
  assert.equal(await store.get(expiredKey),null);assert.equal(await store.set(expiredKey,raw,60,true),false);
  await disableNetwork(db);await assert.rejects(store.get(key));await enableNetwork(db);
  assert.equal(await store.get(key),null);
 }finally{delete globalThis.__sessionTestDb;if(env)await env.cleanup();await rm(dir,{recursive:true,force:true});}
});
