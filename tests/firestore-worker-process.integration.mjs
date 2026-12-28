import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {unlink,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc} from 'firebase/firestore';

const environment=process.env.FIRESTORE_EMULATOR_HOST
 ? await initializeTestEnvironment({
    projectId:'demo-cd-validation',
    firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}
   })
 : null;
const emulatorTest=environment?test:test.skip;
after(async()=>{if(environment)await environment.cleanup();});
const exitOf=child=>new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});

emulatorTest('independent OS processes recover multiple crashed leases and reject stale ACK',{timeout:120000},async t=>{
 await environment.clearFirestore();
 const db=environment.authenticatedContext('PLBc4nourMW6OsxipJWzVPop3Qg2').firestore();
 const taskIds=Array.from({length:8},(_,i)=>`process-recovery-${i}`);
 for(const taskId of taskIds){
  await setDoc(doc(db,'_worker_tasks',taskId),{id:taskId,kind:'process-recovery',payload:{synthetic:true,index:taskIds.indexOf(taskId)},status:'pending',attempts:0,fencingToken:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
 }

 const env={...process.env};
 const markerDir=new URL('./',import.meta.url);
 const crashed=[];
 t.after(async()=>{for(const item of crashed){if(item.child.exitCode===null&&!item.child.killed)item.child.kill('SIGKILL');await unlink(item.marker).catch(()=>{});}});
 for(const taskId of taskIds.slice(0,4)){
  const marker=new URL(`.firestore-worker-${taskId}.json`,markerDir);
  await unlink(marker).catch(()=>{});
  let childError='';
  const child=spawn(process.execPath,[fileURLToPath(new URL('fixtures/firestore-worker-process.mjs',import.meta.url)),'claim',taskId,fileURLToPath(marker)],{stdio:['ignore','ignore','pipe'],env});
  child.stderr.on('data',chunk=>childError+=chunk);
  crashed.push({taskId,child,marker,childError:()=>childError});
 }
 for(const item of crashed){
  let markerSeen=false;
  for(let i=0;i<100;i++){
   try{await readFile(item.marker,'utf8');markerSeen=true;break;}catch{}
   if(item.child.exitCode!==null)break;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(markerSeen,true,`process A did not acquire ${item.taskId}: ${item.childError()}`);
  assert.ok(item.child.pid,'process A must start');
  process.kill(item.child.pid,'SIGKILL');
 }
 await new Promise(resolve=>setTimeout(resolve,2600));

 const recoveries=taskIds.slice(0,4).map(taskId=>{
  const recovered=spawn(process.execPath,[fileURLToPath(new URL('fixtures/firestore-worker-process.mjs',import.meta.url)),'recover',taskId],{stdio:['ignore','pipe','pipe'],env});
  const exited=exitOf(recovered);
  let output='',errors='';
  recovered.stdout.on('data',chunk=>output+=chunk);
  recovered.stderr.on('data',chunk=>errors+=chunk);
  return {taskId,recovered,exited,output:()=>output,error:()=>errors};
 });
 for(const item of recoveries){
  const code=await item.exited;
  assert.equal(code,0,`process B failed ${item.taskId}: ${item.error()}`);
  const result=JSON.parse(item.output());
  assert.equal(result.status,'completed');
  assert.equal((await getDoc(doc(db,'_migration_receipts','task-'+item.taskId))).exists(),true);
 }

 for(const taskId of taskIds.slice(4)){
  const result=spawn(process.execPath,[fileURLToPath(new URL('fixtures/firestore-worker-process.mjs',import.meta.url)),'recover',taskId],{stdio:['ignore','pipe','pipe'],env});
  let output='';
  result.stdout.on('data',chunk=>output+=chunk);
  const code=await new Promise(resolve=>result.once('exit',resolve));
  assert.equal(code,0);
  assert.equal(JSON.parse(output).status,'completed');
 }

 for(const taskId of taskIds){
  const final=await getDoc(doc(db,'_worker_tasks',taskId));
  assert.equal(final.data()?.status,'completed');
  assert.equal((await getDoc(doc(db,'_migration_receipts','task-'+taskId))).exists(),true);
 }

 const staleTask=taskIds[0];
 const stale=spawn(process.execPath,[fileURLToPath(new URL('fixtures/firestore-worker-process.mjs',import.meta.url)),'stale-complete',staleTask,'process-stale','1'],{stdio:['ignore','pipe','pipe'],env});
 let staleError='';
 stale.stderr.on('data',chunk=>staleError+=chunk);
 const staleCode=await new Promise(resolve=>stale.once('exit',resolve));
 assert.notEqual(staleCode,0,'obsolete process ACK must be rejected');
 assert.equal((await getDoc(doc(db,'_worker_tasks',staleTask))).data()?.status,'completed');
 for(const item of crashed)await unlink(item.marker).catch(()=>{});
});
