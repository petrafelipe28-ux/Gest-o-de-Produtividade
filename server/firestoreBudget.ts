/** Server-only SDK boundary. Never changes query semantics or returns a truncated history. */
import * as sdk from 'firebase/firestore';
import {resourceBudget} from './resourceBudgetManager';
import {firebasePrimaryTarget,currentMigrationCertificate} from './migrationAuthority';
import {firestoreOnlyRequested} from './firestoreOnlyConfig';
import {assertFreshBootstrapTarget} from './firestoreFreshBootstrapTarget';
import {readFreshBootstrap,type FreshBootstrapMarker} from './firestoreFreshBootstrap';
import {randomUUID} from 'node:crypto';
export * from 'firebase/firestore';
function bounded(ref:any){
 const n=ref?._query?.limit;
 if(Number.isSafeInteger(n)&&n>0&&n<=1000)return n;
 throw Object.assign(Error('Consulta integral suspensa. Utilize uma consulta limitada e um orçamento aprovado.'),{code:'FIRESTORE_UNBOUNDED',statusCode:503});
}
export const getDoc:typeof sdk.getDoc=(ref:any)=>resourceBudget.firestore('reads',1,()=>sdk.getDoc(ref)) as any;
export const getDocFromServer:typeof sdk.getDocFromServer=(ref:any)=>resourceBudget.firestore('reads',1,()=>sdk.getDocFromServer(ref)) as any;
export const getDocs:typeof sdk.getDocs=(ref:any)=>resourceBudget.firestore('reads',bounded(ref),()=>sdk.getDocs(ref)) as any;
export const getDocsFromServer:typeof sdk.getDocsFromServer=(ref:any)=>resourceBudget.firestore('reads',bounded(ref),()=>sdk.getDocsFromServer(ref)) as any;
// Aggregations charge index batches as well; reserve 1,000 units, never call them in Redis-primary mode.
export const getCountFromServer:typeof sdk.getCountFromServer=(ref:any)=>resourceBudget.firestore('reads',1000,()=>sdk.getCountFromServer(ref)) as any;
export const setDoc:typeof sdk.setDoc=((...args:any[])=>firebasePrimaryTarget()?runTransaction(args[0].firestore,async tx=>{(tx.set as any)(...args);}):resourceBudget.firestore('writes',1,()=>(sdk.setDoc as any)(...args))) as any;
export const deleteDoc:typeof sdk.deleteDoc=(ref:any)=>firebasePrimaryTarget()?runTransaction(ref.firestore,async tx=>{tx.delete(ref);}):resourceBudget.firestore('deletes',1,()=>sdk.deleteDoc(ref));
export const writeBatch:typeof sdk.writeBatch=(db:any)=>{
 const batch=sdk.writeBatch(db);let writes=0,deletes=0,committed=false;const proxy:any={},pending:Array<{name:string;args:any[]}>=[];
 for(const name of ['set','update','delete'])proxy[name]=(...args:any[])=>{if(committed)throw Error('Lote já enviado.');if(name==='delete')deletes++;else writes++;if(firebasePrimaryTarget())pending.push({name,args});else(batch as any)[name](...args);return proxy;};
 proxy.commit=()=>{if(committed)return Promise.reject(Error('Lote já enviado.'));committed=true;if(!writes&&!deletes)return Promise.resolve();if(firebasePrimaryTarget())return runTransaction(db,async tx=>{for(const p of pending)(tx as any)[p.name](...p.args);});return (async()=>{if(writes)await resourceBudget.firestore('writes',writes,async()=>undefined);if(deletes)await resourceBudget.firestore('deletes',deletes,async()=>undefined);return batch.commit();})();};
 return proxy;
};
export const runTransaction:typeof sdk.runTransaction=((db:any,update:any,options:any)=>{
 return sdk.runTransaction(db,async(tx:any)=>{
  if(firebasePrimaryTarget()){
   const lease:any=await resourceBudget.firestore('reads',1,()=>tx.get(sdk.doc(db,'config','runtime_writer_v1')));
   if(!lease.exists()||lease.data().owner!==writerId||lease.data().expiresAt<=Date.now()){writerExpires=0;throw Object.assign(Error('Instância substituída ou sessão de escrita expirada. Repita após a recuperação.'),{code:'FIRESTORE_WRITER_FENCED',statusCode:503});}
  }
  let writes=0,deletes=0;const proxy:any={get:(ref:any)=>resourceBudget.firestore('reads',1,()=>tx.get(ref))};
  for(const name of ['set','update','delete'])proxy[name]=(...args:any[])=>{if(name==='delete')deletes++;else writes++;tx[name](...args);return proxy;};
  const result=await update(proxy);if(writes)await resourceBudget.firestore('writes',writes,async()=>undefined);if(deletes)await resourceBudget.firestore('deletes',deletes,async()=>undefined);return result;
 },options);
}) as typeof sdk.runTransaction;

const writerId=randomUUID();let writerExpires=0;
export function hasFirestoreWriterLease(){return !firebasePrimaryTarget()||writerExpires>Date.now();}
/** A new verified instance fences the previous writer before loading its state.
 * Every business transaction reads this lease, so an old in-flight transaction
 * cannot commit after takeover, even during Render's rolling deploy. */
export async function claimFirestoreWriter(db:any){
 const fresh=firestoreOnlyRequested();
 if(fresh)assertFreshBootstrapTarget();
 else currentMigrationCertificate();
 async function renew(takeover=false){
  const expiresAt=Date.now()+300000;
  await sdk.runTransaction(db,async tx=>{
   // Verify the marker and administrator in the same transaction as takeover.
   if(fresh&&takeover){
    const read=async(collection:string,id:string)=>{
     const snapshot=await resourceBudget.firestore('reads',1,()=>tx.get(sdk.doc(db,collection,id)));
     return snapshot.exists()?snapshot.data():null;
    };
    await readFreshBootstrap({
     marker:async()=>await read('config','firestore_only_bootstrap_v1') as FreshBootstrapMarker|null,
     supervisor:async id=>await read('supervisores',id) as any
    });
   }
   const ref=sdk.doc(db,'config','runtime_writer_v1');
   const previous:any=await resourceBudget.firestore('reads',1,()=>tx.get(ref));
   if(!takeover&&previous.data()?.owner!==writerId){writerExpires=0;throw Object.assign(Error('Instância substituída.'),{code:'FIRESTORE_WRITER_FENCED'});}
   await resourceBudget.firestore('writes',1,async()=>undefined);
   tx.set(ref,{owner:writerId,expiresAt,epoch:(previous.data()?.epoch||0)+(takeover?1:0)});
  });
  writerExpires=expiresAt;
 }
 await renew(true);
 const timer=setInterval(()=>{if(writerExpires>Date.now())void renew().catch(()=>console.warn('[Autoridade] Renovação da permissão de escrita não confirmada.'));},60000);timer.unref();
}
