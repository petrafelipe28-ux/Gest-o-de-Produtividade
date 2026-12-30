import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,runTransaction,setDoc} from 'firebase/firestore';
import {writeFile,readFile} from 'node:fs/promises';

const mode=process.argv[2];
const taskId=process.argv[3]||'process-task';
const marker=process.argv[4];
const project='demo-cd-validation';
const environment=await initializeTestEnvironment({
 projectId:project,
 firestore:{rules:await readFile(new URL('../../firestore.rules',import.meta.url),'utf8')}
});
const db=environment.authenticatedContext('PLBc4nourMW6OsxipJWzVPop3Qg2').firestore();

async function claim(){
 const ref=doc(db,'_worker_tasks',taskId);
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref);
  if(!snap.exists())throw Error('task_missing');
  const task=snap.data();
  if(task.status==='leased'&&Number(task.leaseExpiresAt||0)>Date.now())return;
  tx.set(ref,{...task,status:'leased',leaseOwner:`process-${process.pid}`,leaseExpiresAt:Date.now()+2500,fencingToken:Number(task.fencingToken||0)+1,updatedAt:new Date().toISOString()});
 });
 if(marker)await writeFile(marker,JSON.stringify({pid:process.pid,taskId,mode}),{mode:0o600});
}

async function recover(){
 const now=Date.now();
 const ref=doc(db,'_worker_tasks',taskId);
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref);
  if(!snap.exists())throw Error('task_missing');
  const task=snap.data();
  if(task.status==='leased'&&Number(task.leaseExpiresAt||0)>now)return;
  tx.set(ref,{...task,status:'pending',leaseOwner:null,leaseExpiresAt:0,recoveredAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString()});
 });
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref);
  const task=snap.data();
  const owner=`process-${process.pid}`;
  const fencingToken=Number(task.fencingToken||0)+1;
  tx.set(ref,{...task,status:'leased',leaseOwner:owner,leaseExpiresAt:Date.now()+6000,fencingToken,updatedAt:new Date().toISOString()});
 });
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref);
  const task=snap.data();
  if(task.leaseOwner!==`process-${process.pid}`)throw Error('worker_claim_lost');
  tx.set(ref,{...task,status:'completed',leaseOwner:null,leaseExpiresAt:0,receipt:{processPid:process.pid,completedAt:new Date().toISOString()},completedAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  tx.set(doc(db,'_migration_receipts',`task-${taskId}`),{kind:'worker_process',taskId,completedAt:new Date().toISOString()});
 });
}

if(mode==='setup'){
 await setDoc(doc(db,'_worker_tasks',taskId),{id:taskId,kind:'process-recovery',payload:{synthetic:true},status:'pending',attempts:0,fencingToken:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
}else if(mode==='claim'){
 await claim();
 await new Promise(resolve=>setTimeout(resolve,15000));
}else if(mode==='recover'){
 await recover();
 const final=await getDoc(doc(db,'_worker_tasks',taskId));
 process.stdout.write(JSON.stringify({status:final.data()?.status,receipt:final.data()?.receipt||null}));
}else if(mode==='stale-complete'){
 const ref=doc(db,'_worker_tasks',taskId);
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref);
  if(!snap.exists())throw Error('task_missing');
  const task=snap.data();
  const staleOwner=process.argv[4]||'process-stale';
  const staleToken=Number(process.argv[5]||1);
  if(task.status==='completed')throw Error('worker_claim_lost_completed');
  if(task.leaseOwner!==staleOwner||task.fencingToken!==staleToken){
   throw Error('worker_claim_lost');
  }
  tx.set(ref,{...task,status:'completed'});
 });
}else{
 throw Error('invalid_process_mode');
}
await environment.cleanup();
