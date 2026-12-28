import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {writeFile,rm,readFile} from 'node:fs/promises';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {after} from 'node:test';
import {doc,getDoc,setDoc,Timestamp} from 'firebase/firestore';

const environment=process.env.FIRESTORE_EMULATOR_HOST
 ? await initializeTestEnvironment({
    projectId:'demo-cd-validation',
    firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}
   })
 : null;
const emulatorTest=environment?test:test.skip;

after(async()=>{if(environment)await environment.cleanup();});

emulatorTest('create-only backup restore preserves IDs and native timestamp in emulator',async()=>{
 const temp=new URL('.firestore-backup-emulator-temp.mjs',import.meta.url);
 const result=await build({entryPoints:['server/firestoreBackup.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false});
 await writeFile(temp,result.outputFiles[0].text,{mode:0o600,flag:'w'});
 const api=await import(temp.href);
 try{
  const db=environment.authenticatedContext('PLBc4nourMW6OsxipJWzVPop3Qg2').firestore();
  await setDoc(doc(db,'config','existing'),{kind:'original',count:1});
  const {payload,manifest}=api.buildFirestoreBackup({
   config:[
    {id:'existing',kind:'backup-must-not-overwrite',count:2},
    {id:'new',kind:'created',count:1,createdAt:Timestamp.fromMillis(1700000000123)}
   ]
  },'2026-12-18T12:00:00Z');
  assert.equal(api.verifyFirestoreBackup(payload,manifest),true);
  const restored=await api.restoreFirestoreBackupCreateOnly(db,payload,manifest);
  assert.deepEqual({created:restored.created,existing:restored.existing,documentCount:restored.documentCount},{created:1,existing:1,documentCount:2});
  assert.equal((await getDoc(doc(db,'config','existing'))).data().kind,'original');
  const created=await getDoc(doc(db,'config','new'));
  assert.equal(created.data().kind,'created');
  assert.equal(created.data().createdAt.toMillis(),1700000000123);
  const repeated=await api.restoreFirestoreBackupCreateOnly(db,payload,manifest);
  assert.deepEqual({created:repeated.created,existing:repeated.existing},{created:0,existing:2});
 }finally{
  await rm(temp,{force:true});
 }
});
