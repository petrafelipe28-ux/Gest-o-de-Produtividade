import {randomUUID,createHash} from 'node:crypto';

export interface DurableOutboxEvent {
 pedido:string;
 chave_evento:string;
 event:Record<string,unknown>;
}

async function firestoreModules(){
 const [{getFirestoreDb},budget,contract]=await Promise.all([
  import('./firebase.ts'),
  import('./firestoreBudget.ts'),
  import('./sharepointContract.ts')
 ]);
 return {getFirestoreDb,...budget,...contract};
}

export function validateOutboxEvent(event:DurableOutboxEvent){
 if(!event||typeof event.pedido!=='string'||!event.pedido||event.pedido.length>150||
    typeof event.chave_evento!=='string'||!event.chave_evento||
    !event.event||typeof event.event!=='object'||Array.isArray(event.event))throw Error('invalid_outbox_event');
 return event;
}

export function outboxLeaseValid(data:any,owner:string,now=Date.now()){
 return !!data&&data.leaseOwner===owner&&Number(data.leaseExpiresAt||0)>now&&typeof data.chave_evento==='string';
}

export function outboxClaimAllowed(data:any,now=Date.now()){
 if(!data||data.status==='completed'||data.status==='permanent')return false;
 if(data.status==='retry'&&Number(data.retryAt||0)>now)return false;
 if(Number(data.leaseExpiresAt||0)>now)return false;
 return true;
}

export function assertOutboxMigrationNotHeld(data:any){
 if(data?.status==='permanent'&&data?.lastError==='migration_reconciliation_required')throw Error('outbox_migration_reconciliation_required');
}
export const sharePointIsolated=()=>process.env.SHAREPOINT_MIGRATION_ISOLATED==='true';
function stableEvent(value:any):string {const sorted=(v:any):any=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;return JSON.stringify(sorted(value));}
export async function stageIsolatedFirestoreEvent(db:any,api:any,event:DurableOutboxEvent){
 validateOutboxEvent(event);
 const id='sharepoint-held-'+createHash('sha256').update(JSON.stringify([event.pedido,event.chave_evento])).digest('hex');
 return api.runTransaction(db,async(tx:any)=>{
  const ref=api.doc(db,'_migration_quarantine',id),saved=await tx.get(ref);
  if(saved.exists()){
   const value=saved.data();if(value.kind!=='sharepoint_isolated_event_v1'||value.pedido!==event.pedido||value.chave_evento!==event.chave_evento||stableEvent(value.event)!==stableEvent(event.event))throw Error('outbox_isolation_identity_conflict');
   return false;
  }
  tx.set(ref,{id,kind:'sharepoint_isolated_event_v1',pedido:event.pedido,chave_evento:event.chave_evento,event:event.event,status:'held',createdAt:new Date().toISOString()});return true;
 });
}

export async function stageFirestoreOutbox(events:readonly DurableOutboxEvent[]){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 let staged=0;
 for(const raw of events){
  const event=validateOutboxEvent(raw);
  if(sharePointIsolated()){
   if(await stageIsolatedFirestoreEvent(db,{doc,runTransaction},event))staged++;
   continue;
  }
  await runTransaction(db,async tx=>{
   const pendingRef=doc(db,'_sharepoint_outbox',event.pedido);
   const ackRef=doc(db,'_sharepoint_ack',event.pedido);
   const [pending,ack]=await Promise.all([tx.get(pendingRef),tx.get(ackRef)]);
   if(pending.exists())assertOutboxMigrationNotHeld(pending.data());
   if(ack.exists()&&ack.data()?.chave_evento===event.chave_evento)return false;
   if(pending.exists()&&pending.data()?.chave_evento===event.chave_evento)return false;
   tx.set(pendingRef,{pedido:event.pedido,chave_evento:event.chave_evento,event:event.event,createdAt:new Date().toISOString(),leaseOwner:null,leaseExpiresAt:0,attempts:Number(pending.data()?.attempts||0),retryAt:0,lastError:null});
   staged++;
   return true;
  });
 }
 return staged;
}

export async function claimFirestoreOutbox(pedido:string,leaseSeconds=120){
 if(sharePointIsolated())return null;
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 if(!pedido||pedido.length>150)throw Error('invalid_outbox_event');
 if(!Number.isSafeInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>900)throw Error('invalid_outbox_lease');
 const owner=randomUUID();
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_sharepoint_outbox',pedido),snapshot=await tx.get(ref);
  if(!snapshot.exists())return null;
  const data=snapshot.data();
  const now=Date.now();
  if(!outboxClaimAllowed(data,now))return null;
  const expiresAt=now+leaseSeconds*1000;
  const fencingToken=Number(data.fencingToken||0)+1;
  const attempts=Number(data.attempts||0)+1;
  tx.set(ref,{...data,leaseOwner:owner,leaseExpiresAt:expiresAt,attempts,lastClaimAt:new Date().toISOString(),fencingToken});
  return {owner,expiresAt,fencingToken,event:{pedido:data.pedido,chave_evento:data.chave_evento,event:data.event}};
 });
}

export async function renewFirestoreOutboxLease(pedido:string,owner:string,chave:string,fencingToken:number,leaseSeconds=120){
 if(sharePointIsolated())throw Error('sharepoint_isolation_active');
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 if(!pedido||!owner||!chave||!Number.isSafeInteger(fencingToken)||fencingToken<1)throw Error('invalid_outbox_lease');
 if(!Number.isSafeInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>900)throw Error('invalid_outbox_lease');
 const now=Date.now();
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_sharepoint_outbox',pedido),snapshot=await tx.get(ref);
  if(!snapshot.exists())return false;
  const data=snapshot.data();
  if(!outboxLeaseValid(data,owner,now)||data.chave_evento!==chave||data.fencingToken!==fencingToken)return false;
  const leaseExpiresAt=now+leaseSeconds*1000;
  tx.set(ref,{...data,leaseExpiresAt,leaseRenewedAt:new Date(now).toISOString()});
  return {leaseExpiresAt,fencingToken};
 });
}

export async function failFirestoreOutbox(pedido:string,owner:string,chave:string,errorCode:string,permanent=false,retrySeconds=300){
 if(sharePointIsolated())throw Error('sharepoint_isolation_active');
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_sharepoint_outbox',pedido),snapshot=await tx.get(ref);
  if(!snapshot.exists())return false;
  const data=snapshot.data();
  if(permanent&&data.status==='permanent'&&data.lastError===errorCode&&data.chave_evento===chave)return true;
  if(!permanent&&data.status==='retry'&&data.lastError===errorCode&&data.chave_evento===chave)return true;
  if(data.leaseOwner!==owner||data.chave_evento!==chave||Number(data.leaseExpiresAt||0)<=Date.now())throw Error('outbox_claim_lost');
  const attempts=Number(data.attempts||0);
  tx.set(ref,{...data,status:permanent?'permanent':'retry',leaseOwner:null,leaseExpiresAt:0,lastError:errorCode,retryAt:permanent?0:Date.now()+retrySeconds*1000,attempts,updatedAt:new Date().toISOString()});
  return true;
 });
}

export async function ackFirestoreOutbox(pedido:string,owner:string,chave:string,fencingToken?:number){
 if(sharePointIsolated())throw Error('sharepoint_isolation_active');
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 if(!pedido||!owner||!chave)throw Error('invalid_outbox_ack');
 return runTransaction(db,async tx=>{
  const pendingRef=doc(db,'_sharepoint_outbox',pedido),ackRef=doc(db,'_sharepoint_ack',pedido);
  const [pending,ack]=await Promise.all([tx.get(pendingRef),tx.get(ackRef)]);
  if(!pending.exists())return ack.exists()&&ack.data()?.chave_evento===chave;
  const data=pending.data();
  if(data.leaseOwner!==owner||data.chave_evento!==chave||Number(data.leaseExpiresAt||0)<=Date.now())throw Error('outbox_claim_lost');
  if(fencingToken!==undefined&&data.fencingToken!==fencingToken)throw Error('outbox_claim_lost');
  tx.set(ackRef,{pedido,chave_evento:chave,ackedAt:new Date().toISOString()});
  tx.delete(pendingRef);
  return true;
 });
}

export async function getFirestoreOutbox(pedido:string){
 const {getFirestoreDb,doc,getDocFromServer}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 if(!pedido||pedido.length>150)throw Error('invalid_outbox_event');
 const snapshot=await getDocFromServer(doc(db,'_sharepoint_outbox',pedido));
 return snapshot.exists()?snapshot.data():null;
}

export async function countFirestoreOutbox(){
 const {getFirestoreDb,collection,getCountFromServer}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 const [pending,ack]=await Promise.all([
  getCountFromServer(collection(db,'_sharepoint_outbox')),
  getCountFromServer(collection(db,'_sharepoint_ack'))
 ]);
 return {pending:pending.data().count,ack:ack.data().count};
}

export async function dispatchFirestoreOutbox(url:string,guard:(event:any)=>boolean){
 if(sharePointIsolated())return 0;
 const {getFirestoreDb,collection,doc,getDocFromServer,setDoc,query,limit,getDocsFromServer,orderBy,documentId,startAfter,checkSharePointAck,isOrderRejection}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 if(!/^https:\/\//.test(url))throw Error('invalid_sharepoint_url');
 const cursorRef=doc(db,'_sharepoint_cursor','main');
 const cursorSnapshot=await getDocFromServer(cursorRef);
 const cursor=cursorSnapshot.exists()&&typeof cursorSnapshot.data()?.documentId==='string'?cursorSnapshot.data().documentId:'';
 const page=(after:string)=>query(collection(db,'_sharepoint_outbox'),orderBy(documentId()),...(after?[startAfter(after)]:[]),limit(4));
 let snapshot=await getDocsFromServer(page(cursor));
 if(snapshot.empty&&cursor)snapshot=await getDocsFromServer(page(''));
 // Advance before dispatch: a crash delays this page until the next full scan,
 // but cannot let a permanently blocked first page starve later events.
 await setDoc(cursorRef,{documentId:snapshot.empty?'':snapshot.docs[snapshot.docs.length-1].id});
 let sent=0;
 for(const document of snapshot.docs){
  const data=document.data();
  const pedido=typeof data.pedido==='string'?data.pedido:'';
  const chave=typeof data.chave_evento==='string'?data.chave_evento:'';
  if(!pedido||!chave||!guard(data.event))continue;
  const claimed=await claimFirestoreOutbox(pedido,120);
  if(!claimed||claimed.owner===undefined||claimed.event?.chave_evento!==chave)continue;
  const item=data.event;
  let reason:string|null=null;
  let permanent=false;
  try{
   const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':chave,'User-Agent':'CD-Logistica-Firestore-Outbox/1.0'},body:JSON.stringify(item),signal:AbortSignal.timeout(20000),redirect:'error'});
   const ack=await response.json().catch(()=>null);
   reason=checkSharePointAck(response.status,ack,item);
    permanent=isOrderRejection(response.status,ack,item);
  }catch(error){
   reason=(error as Error)?.name==='TimeoutError'?'Timeout aguardando confirmação do SharePoint':'Falha de comunicação com SharePoint';
  }
  if(reason){
    await failFirestoreOutbox(pedido,claimed.owner,chave,reason,permanent,permanent?0:300).catch(()=>{});
    continue;
  }else{
   await ackFirestoreOutbox(pedido,claimed.owner,chave,claimed.fencingToken);
   sent++;
  }
 }
 return sent;
}
