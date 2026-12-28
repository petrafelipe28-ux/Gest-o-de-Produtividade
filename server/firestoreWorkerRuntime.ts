import {randomUUID,createHash} from 'node:crypto';

export type DurableTask={
 id:string;
 kind:string;
 payload:Record<string,unknown>;
 status:'pending'|'leased'|'retry'|'completed'|'permanent';
 attempts:number;
 leaseOwner?:string;
 leaseExpiresAt?:number;
 fencingToken?:number;
 retryAt?:number;
 errorCode?:string;
 createdAt:string;
 updatedAt:string;
};

export function taskBackoff(attempt:number,now=Date.now()){
 const capped=Math.min(15*60_000,1000*2**Math.max(0,attempt-1));
 return now+capped;
}

export function taskLeaseValid(task:DurableTask,owner:string,now=Date.now()){
 return task.status==='leased'&&task.leaseOwner===owner&&Number(task.leaseExpiresAt||0)>now&&Number.isSafeInteger(task.fencingToken);
}

export function taskDigest(payload:unknown){
 return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function firestoreModules(){
 const [{getFirestoreDb},budget]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
 return {getFirestoreDb,...budget};
}

export async function stageFirestoreTask(task:{id:string;kind:string;payload:Record<string,unknown>;createdAt?:string}){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore worker unavailable');
 if(!task.id||task.id.length>150||!task.kind||task.kind.length>100||!task.payload||typeof task.payload!=='object')throw Error('invalid_worker_task');
 const now=new Date().toISOString();
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks',task.id),snapshot=await tx.get(ref);
  if(snapshot.exists()){
   if(snapshot.data()?.fingerprint===taskDigest([task.kind,task.payload]))return false;
   throw Object.assign(Error('worker_task_id_conflict'),{code:'WORKER_TASK_ID_CONFLICT',statusCode:409});
  }
  tx.set(ref,{id:task.id,kind:task.kind,payload:task.payload,status:'pending',attempts:0,createdAt:task.createdAt||now,updatedAt:now,fingerprint:taskDigest([task.kind,task.payload])});
  return true;
 });
}

export async function claimFirestoreTask(id:string,leaseSeconds=120){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore worker unavailable');
 if(!Number.isSafeInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>900)throw Error('invalid_worker_lease');
 const owner=randomUUID(),now=Date.now();
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks',id),snapshot=await tx.get(ref);
  if(!snapshot.exists())return null;
  const task=snapshot.data() as DurableTask;
  if(task.status==='completed'||task.status==='permanent'||(task.status==='retry'&&Number(task.retryAt||0)>now))return null;
  if(task.status==='leased'&&Number(task.leaseExpiresAt||0)>now)return null;
  const fencingToken=Number(task.fencingToken||0)+1;
  const leaseExpiresAt=now+leaseSeconds*1000;
  tx.set(ref,{...task,status:'leased',leaseOwner:owner,leaseExpiresAt,fencingToken,updatedAt:new Date(now).toISOString()});
  return {owner,leaseExpiresAt,fencingToken,task:{...task,status:'leased',leaseOwner:owner,leaseExpiresAt,fencingToken}};
 });
}

export async function renewFirestoreTaskLease(id:string,owner:string,fencingToken:number,leaseSeconds=120){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore worker unavailable');
 if(!Number.isSafeInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>900)throw Error('invalid_worker_lease');
 const now=Date.now();
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks',id),snapshot=await tx.get(ref);
  if(!snapshot.exists())return false;
  const task=snapshot.data() as DurableTask;
  if(!taskLeaseValid(task,owner,now)||task.fencingToken!==fencingToken)return false;
  const leaseExpiresAt=now+leaseSeconds*1000;
  tx.set(ref,{...task,leaseExpiresAt,updatedAt:new Date(now).toISOString()});
  return {leaseExpiresAt,fencingToken};
 });
}

export async function completeFirestoreTask(id:string,owner:string,fencingToken:number,receipt:Record<string,unknown>={}){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore worker unavailable');
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks',id),snapshot=await tx.get(ref);
  if(!snapshot.exists())return false;
  const task=snapshot.data() as DurableTask;
  if(task.status==='completed')return true;
  if(!taskLeaseValid(task,owner)||task.fencingToken!==fencingToken)throw Object.assign(Error('worker_claim_lost'),{code:'WORKER_CLAIM_LOST',statusCode:409});
  tx.set(ref,{...task,status:'completed',leaseOwner:null,leaseExpiresAt:0,receipt,completedAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  tx.set(doc(db,'_migration_receipts','task-'+id),{kind:'worker',taskId:id,fencingToken,receipt,completedAt:new Date().toISOString()});
  return true;
 });
}

export async function failFirestoreTask(id:string,owner:string,fencingToken:number,errorCode:string,permanent=false){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore worker unavailable');
 const now=Date.now();
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks',id),snapshot=await tx.get(ref);
  if(!snapshot.exists())return false;
  const task=snapshot.data() as DurableTask;
  if(permanent&&task.status==='permanent'&&task.errorCode===errorCode)return true;
  if(!permanent&&task.status==='retry'&&task.errorCode===errorCode)return true;
  if(!taskLeaseValid(task,owner)||task.fencingToken!==fencingToken)throw Object.assign(Error('worker_claim_lost'),{code:'WORKER_CLAIM_LOST',statusCode:409});
  const attempts=Number(task.attempts||0)+1;
  if(permanent){
   tx.set(ref,{...task,status:'permanent',attempts,errorCode,leaseOwner:null,leaseExpiresAt:0,updatedAt:new Date(now).toISOString()});
  }else{
   const retryAt=taskBackoff(attempts,now);
   tx.set(ref,{...task,status:'retry',attempts,errorCode,retryAt,leaseOwner:null,leaseExpiresAt:0,updatedAt:new Date(now).toISOString()});
  }
  return true;
 });
}

export async function recoverFirestoreTasks(limit=100){
 const {getFirestoreDb,collection,query,where,limit:limitQuery,getDocsFromServer,doc,runTransaction,orderBy,startAfter}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore worker unavailable');
 if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('invalid_worker_recovery_limit');
 const now=Date.now();
 let recovered=0;
 let scanned=0;
 for(const status of ['retry','leased'] as const){
  let cursor:any=null;
  for(let page=0;page<10;page++){
   let pageQuery=query(collection(db,'_worker_tasks'),where('status','==',status),orderBy('createdAt'),limitQuery(limit));
   if(cursor)pageQuery=query(collection(db,'_worker_tasks'),where('status','==',status),orderBy('createdAt'),startAfter(cursor),limitQuery(limit));
   const snapshot=await getDocsFromServer(pageQuery);
   if(!snapshot.docs.length)break;
   scanned+=snapshot.docs.length;
   for(const document of snapshot.docs){
    const task=document.data() as DurableTask;
    const retryDue=status==='retry'&&Number(task.retryAt||0)>0&&Number(task.retryAt||0)<=now;
    const leaseExpired=status==='leased'&&Number(task.leaseExpiresAt||0)>0&&Number(task.leaseExpiresAt||0)<=now;
    if(!retryDue&&!leaseExpired)continue;
    const changed=await runTransaction(db,async tx=>{
     const ref=doc(db,'_worker_tasks',document.id);
     const current=await tx.get(ref);
     if(!current.exists())return false;
     const latest=current.data() as DurableTask;
     const canRecover=(latest.status==='retry'&&Number(latest.retryAt||0)<=now)||
       (latest.status==='leased'&&Number(latest.leaseExpiresAt||0)<=now);
     if(!canRecover)return false;
     tx.set(ref,{...latest,status:'pending',leaseOwner:null,leaseExpiresAt:0,retryAt:0,recoveredAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString()});
     return true;
    });
    if(changed)recovered++;
   }
   const next=snapshot.docs[snapshot.docs.length-1];
   if(!next||next===cursor)throw Error('worker_recovery_pagination_stalled');
   cursor=next;
   if(snapshot.docs.length<limit)break;
  }
 }
 return {scanned,recovered};
}

