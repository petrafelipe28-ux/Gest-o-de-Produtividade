/** Collection-scoped maintenance fence. No automatic expiry or takeover.
 * Recovery requires an external, supervised global quiescence procedure:
 * checking a token before delete alone cannot fence an already in-flight delete.
 */
import {randomUUID} from 'node:crypto';

export interface MaintenanceFenceStore {
 acquire(collection:string,token:string):Promise<boolean>;
 verify(collection:string,token:string):Promise<boolean>;
 release(collection:string,token:string):Promise<boolean>;
 /** Atomically replace exactly the observed abandoned token. */
 recover?(collection:string,expectedToken:string,newToken:string,audit:{operator:string;reason:string}):Promise<boolean>;
}
const COLLECTION=/^[a-z_]+$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createFirestoreMaintenanceFenceStore(db:any):MaintenanceFenceStore {
 const refFor=async(collection:string)=>{
  const {doc}=await import('./firestoreBudget.ts');
  return doc(db,'_operational_manifest_maintenance',collection);
 };
 return {
  async acquire(collection,token){
   const {runTransaction}=await import('./firestoreBudget.ts');
   const ref=await refFor(collection);
   return runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(snap.exists()&&snap.data().token!==null)return false;
    tx.set(ref,{token});return true;
   });
  },
  async verify(collection,token){
   const {getDocFromServer}=await import('./firestoreBudget.ts');
   const snap=await getDocFromServer(await refFor(collection));
   return snap.exists()&&snap.data().token===token;
  },
  async release(collection,token){
   const {runTransaction}=await import('./firestoreBudget.ts');
   const ref=await refFor(collection);
   return runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists()||snap.data().token!==token)return false;
    tx.set(ref,{token:null});return true;
   });
  },
  async recover(collection,expectedToken,newToken,audit){
   const {runTransaction}=await import('./firestoreBudget.ts');
   const ref=await refFor(collection);
   return runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists()||snap.data().token!==expectedToken)return false;
    const data=snap.data();
    // A generation number prevents a later release from resurrecting the old owner.
    const generation=Number.isSafeInteger(data.generation)&&data.generation>=0?data.generation:0;
    tx.set(ref,{token:newToken,generation:generation+1,recoveredFrom:expectedToken,
     recovery:{operator:audit.operator,reason:audit.reason,atMs:Date.now()}});
    return true;
   });
  }
 };
}
export async function acquireMaintenanceFence(store:MaintenanceFenceStore,collection:string):Promise<string>{
 if(!COLLECTION.test(collection))throw Error('FIRESTORE_MAINTENANCE_INVALID_COLLECTION');
 const token=randomUUID();
 if(!await store.acquire(collection,token))throw Error('FIRESTORE_MAINTENANCE_LOCKED');
 return token;
}
/** Only use after a human has stopped ALL instances/readers and verified there
 * are no in-flight deletes, pending page writes or manifest publications.
 * Never call from startup, request handlers, timers or an automated GC.
 */
export async function recoverAbandonedMaintenanceFence(store:MaintenanceFenceStore,options:{
 collection:string;expectedToken:string;operator:string;reason:string;
 globallyQuiescent:boolean;inFlightOperationsDrained:boolean;
}):Promise<string>{
 if(!COLLECTION.test(options.collection)||!UUID.test(options.expectedToken)||
  !options.operator?.trim()||!options.reason?.trim())throw Error('FIRESTORE_MAINTENANCE_INVALID_RECOVERY');
 if(!options.globallyQuiescent||!options.inFlightOperationsDrained)
  throw Error('FIRESTORE_MAINTENANCE_RECOVERY_REQUIRES_QUIESCENCE');
 if(!store.recover)throw Error('FIRESTORE_MAINTENANCE_RECOVERY_UNSUPPORTED');
 const newToken=randomUUID();
 if(!await store.recover(options.collection,options.expectedToken,newToken,{
  operator:options.operator.trim(),reason:options.reason.trim()
 }))throw Error('FIRESTORE_MAINTENANCE_RECOVERY_STALE_TOKEN');
 return newToken;
}
