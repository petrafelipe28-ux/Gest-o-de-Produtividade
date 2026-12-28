import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {collection,doc,getDocs,limit,orderBy,query,runTransaction,setDoc,where,startAfter} from 'firebase/firestore';

const backendUid='PLBc4nourMW6OsxipJWzVPop3Qg2';
const environment=process.env.FIRESTORE_EMULATOR_HOST
 ? await initializeTestEnvironment({
    projectId:'demo-cd-validation',
    firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}
   })
 : null;
const emulatorTest=environment?test:test.skip;
after(async()=>{if(environment)await environment.cleanup();});

emulatorTest('persistent worker concurrence, fencing, retry and restart recovery',async()=>{
 const db=environment.authenticatedContext(backendUid).firestore();
 await environment.clearFirestore();
 const total=225;
 for(let start=0;start<total;start+=50){
  await Promise.all(Array.from({length:Math.min(50,total-start)},(_,i)=>{
   const n=start+i;
   return setDoc(doc(db,'_worker_tasks',`task-${n}`),{
    id:`task-${n}`,kind:'synthetic',payload:{n},status:'pending',attempts:0,
    fencingToken:0,createdAt:new Date(1700000000000+n).toISOString(),updatedAt:new Date(1700000000000+n).toISOString()
   });
  }));
 }
 const initial=await getDocs(query(collection(db,'_worker_tasks'),limit(total+10)));
 assert.equal(initial.docs.length,total,'isolated emulator must start with exactly one synthetic worker batch');

 const id='task-0';
 const claim=async owner=>{
  return runTransaction(db,async tx=>{
   const ref=doc(db,'_worker_tasks',id);
   const snap=await tx.get(ref);
   const task=snap.data();
   if(task.status==='leased'&&task.leaseExpiresAt>Date.now())return null;
   const fencingToken=(task.fencingToken||0)+1;
   const leaseExpiresAt=Date.now()+120000;
   tx.set(ref,{...task,status:'leased',leaseOwner:owner,leaseExpiresAt,fencingToken,updatedAt:new Date().toISOString()});
   return {owner,leaseExpiresAt,fencingToken};
  });
 };
 const [a,b]=await Promise.all([claim('worker-a'),claim('worker-b')]);
 const claims=[a,b].filter(Boolean);
 assert.equal(claims.length,1,'exactly one worker must acquire the lease');
 const winner=claims[0];
 const loser=winner.owner==='worker-a'?'worker-b':'worker-a';
 await assert.rejects(runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks',id);
  const snap=await tx.get(ref);
  const task=snap.data();
  if(task.leaseOwner!==loser||task.fencingToken!==1)throw Object.assign(new Error('worker_claim_lost'),{code:'WORKER_CLAIM_LOST'});
 }),/worker_claim_lost/);

 await runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks','task-1');
  const snap=await tx.get(ref);
  tx.set(ref,{...snap.data(),status:'leased',leaseOwner:'crashed-worker',leaseExpiresAt:Date.now()-1,fencingToken:1});
 });
 await runTransaction(db,async tx=>{
  const ref=doc(db,'_worker_tasks','task-2');
  const snap=await tx.get(ref);
  tx.set(ref,{...snap.data(),status:'retry',retryAt:Date.now()-1,leaseOwner:null,leaseExpiresAt:0,attempts:1});
 });
 let recovered=0;
 for(const status of ['leased','retry']){
  let cursor=null;
  while(true){
   const constraints=[where('status','==',status),orderBy('createdAt'),limit(100)];
   if(cursor)constraints.push(startAfter(cursor));
   const snap=await getDocs(query(collection(db,'_worker_tasks'),...constraints));
   if(!snap.docs.length)break;
   for(const document of snap.docs){
    const task=document.data();
    const expired=status==='leased'&&task.leaseExpiresAt<=Date.now();
    const due=status==='retry'&&task.retryAt<=Date.now();
    if(!expired&&!due)continue;
    await runTransaction(db,async tx=>{
     const current=await tx.get(document.ref);
     const latest=current.data();
     tx.set(document.ref,{...latest,status:'pending',leaseOwner:null,leaseExpiresAt:0,retryAt:0,recoveredAt:new Date().toISOString()});
    });
    recovered++;
   }
   cursor=snap.docs[snap.docs.length-1];
   if(snap.docs.length<100)break;
  }
 }
 assert.equal(recovered,2,'expired lease and due retry must recover after restart');

 const seen=new Set();
 let cursor=null,maxPage=0;
 do{
  const constraints=[where('status','==','pending'),orderBy('createdAt')];
  if(cursor)constraints.push(startAfter(cursor));
  constraints.push(limit(100));
  const snap=await getDocs(query(collection(db,'_worker_tasks'),...constraints));
  maxPage=Math.max(maxPage,snap.docs.length);
  for(const document of snap.docs)seen.add(document.id);
  if(!snap.docs.length)break;
  cursor=snap.docs[snap.docs.length-1];
  if(snap.docs.length<100)break;
 }while(cursor);
 assert.equal(seen.size,total-1,'paged restart recovery must retain all recoverable tasks');
 assert.equal(maxPage<=100,true,'pagination must remain bounded');
});
