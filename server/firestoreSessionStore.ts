import {createHash} from 'node:crypto';
import type {SessionStore} from './sessionSecurity.ts';

export interface LoginRateLimitStore {
 consume(key:string,limit:number,windowSeconds:number):Promise<number>;
}

export function sessionDocumentId(key:string){
 const prefix='cd:sessions:v1:',id=key.startsWith(prefix)?key.slice(prefix.length):null;
 if(!id||!/^[A-Za-z0-9_-]{43}$/.test(id))throw Error('invalid_session_key');
 return id;
}

export interface FirestoreSessionRecord {
 userId:string;
 credentialVersion:string;
 issuedAt:number;
 lastActivity:number;
}

export function validateFirestoreSessionRecord(value:unknown):FirestoreSessionRecord {
 if(!value||typeof value!=='object')throw Error('invalid_session_record');
 const record=value as Record<string,unknown>;
 if(typeof record.userId!=='string'||!record.userId.trim()||
    typeof record.credentialVersion!=='string'||!record.credentialVersion.trim()||
    !Number.isSafeInteger(record.issuedAt)||!Number.isSafeInteger(record.lastActivity)||
    (record.issuedAt as number)<0||(record.lastActivity as number)<(record.issuedAt as number))throw Error('invalid_session_record');
 return {userId:record.userId,credentialVersion:record.credentialVersion,
  issuedAt:record.issuedAt as number,lastActivity:record.lastActivity as number};
}

/** A refresh may extend activity, but must never change the session identity or
 * move its clock backwards. Enforced inside the Firestore transaction. */
export function validFirestoreSessionRefresh(previous:unknown,next:FirestoreSessionRecord):boolean {
 let stored:FirestoreSessionRecord;
 try{stored=validateFirestoreSessionRecord(previous);}catch{return false;}
 return stored.userId===next.userId &&
  stored.credentialVersion===next.credentialVersion &&
  stored.issuedAt===next.issuedAt &&
  next.lastActivity>=stored.lastActivity;
}

export function firestoreSessionExpiry(now:number,ttl:number):number {
 // The session store receives TTL in seconds. Bound it to one day and avoid
 // overflowing the safe integer range used by Firestore timestamps.
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(ttl)||ttl<1||ttl>86400||
    !Number.isSafeInteger(now+ttl*1000))throw Error('invalid_session_ttl');
 return now+ttl*1000;
}

export function createFirestoreSessionStore():SessionStore{
 return {
  async get(key){
   const [{getFirestoreDb},{doc,getDocFromServer}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
   const db=getFirestoreDb();if(!db)throw Error('Firestore session unavailable');
   const id=sessionDocumentId(key);
   const snapshot=await getDocFromServer(doc(db,'_sessions',id));
   if(!snapshot.exists()||snapshot.data()?.revokedAt!==undefined||!Number.isSafeInteger(snapshot.data()?.expiresAt)||snapshot.data().expiresAt<=Date.now())return null;
   // Fail closed for corrupted records instead of returning an invalid login session.
   try{return JSON.stringify(validateFirestoreSessionRecord(snapshot.data()));}
   catch{return null;}
  },
  async set(key,value,ttl,onlyExisting=false){
   const [{getFirestoreDb},{doc,runTransaction}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
   const db=getFirestoreDb();if(!db)throw Error('Firestore session unavailable');
   const id=sessionDocumentId(key);
   let data:FirestoreSessionRecord;
   try{data=validateFirestoreSessionRecord(JSON.parse(value));}catch{throw Error('invalid_session_record')}
   const now=Date.now(),expiresAt=firestoreSessionExpiry(now,ttl);
   return runTransaction(db,async tx=>{
    const ref=doc(db,'_sessions',id),snapshot=await tx.get(ref);
    if(onlyExisting&&(!snapshot.exists()||!Number.isSafeInteger(snapshot.data()?.expiresAt)||snapshot.data().expiresAt<=now))return false;
    if(onlyExisting&&snapshot.exists()&&!validFirestoreSessionRefresh(snapshot.data(),data))return false;
    if(!onlyExisting&&snapshot.exists())return false;
    if(snapshot.exists()&&snapshot.data()?.revokedAt!==undefined)return false;
    tx.set(ref,{
     userId:data.userId,
     credentialVersion:data.credentialVersion,
     issuedAt:data.issuedAt,
     lastActivity:data.lastActivity,
     expiresAt
    });
    return true;
   });
  },
  async del(key){
   const [{getFirestoreDb},{doc,runTransaction}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
   const db=getFirestoreDb();if(!db)throw Error('Firestore session unavailable');
   const id=sessionDocumentId(key);
   await runTransaction(db,async tx=>{
    const ref=doc(db,'_sessions',id),snapshot=await tx.get(ref);
    if(snapshot.exists())tx.set(ref,{...snapshot.data(),revokedAt:Date.now()});
   });
  }
 };
}

export function createFirestoreLoginRateLimitStore():LoginRateLimitStore{
 return {
  async consume(key,limit,windowSeconds){
   const [{getFirestoreDb},{doc,runTransaction}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
   const db=getFirestoreDb();if(!db)throw Error('Firestore login rate unavailable');
   if(typeof key!=='string'||!key||!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(windowSeconds)||windowSeconds<1||windowSeconds>86400)throw Error('invalid_login_rate_limit');
   // A digest prevents truncation collisions and hides user identifiers in document paths.
   const id=createHash('sha256').update(key,'utf8').digest('hex');
   return runTransaction(db,async tx=>{
    const ref=doc(db,'_login_rate_limits',id),snapshot=await tx.get(ref);
    const now=Date.now(),expiresAt=snapshot.data()?.expiresAt;
    const active=Number.isSafeInteger(expiresAt)&&expiresAt>now;
    const oldCount=snapshot.data()?.count;
    // Fail closed if the active rate-limit document is corrupt or saturated.
    if(active&&(!Number.isSafeInteger(oldCount)||oldCount<1||oldCount>=Number.MAX_SAFE_INTEGER))
     throw Error('invalid_login_rate_limit_record');
    const count=active?oldCount+1:1;
    const nextExpiry=active?expiresAt:firestoreSessionExpiry(now,windowSeconds);
    tx.set(ref,{count,expiresAt:nextExpiry});
    return count;
   });
  }
 };
}
