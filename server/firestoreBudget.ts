/** Server-only SDK boundary. Never changes query semantics or returns a truncated history. */
import * as sdk from 'firebase/firestore';
import {resourceBudget} from './resourceBudgetManager';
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
export const setDoc:typeof sdk.setDoc=((...args:any[])=>resourceBudget.firestore('writes',1,()=>(sdk.setDoc as any)(...args))) as any;
export const deleteDoc:typeof sdk.deleteDoc=(ref:any)=>resourceBudget.firestore('writes',1,()=>sdk.deleteDoc(ref));
export const writeBatch:typeof sdk.writeBatch=(db:any)=>{
 const batch=sdk.writeBatch(db);let count=0,committed=false;const proxy:any={};
 for(const name of ['set','update','delete'])proxy[name]=(...args:any[])=>{if(committed)throw Error('Lote já enviado.');count++;(batch as any)[name](...args);return proxy;};
 proxy.commit=()=>{if(committed)return Promise.reject(Error('Lote já enviado.'));committed=true;return count?resourceBudget.firestore('writes',count,()=>batch.commit()):Promise.resolve();};
 return proxy;
};
export const runTransaction:typeof sdk.runTransaction=((db:any,update:any,options:any)=>{
 return sdk.runTransaction(db,async(tx:any)=>{
  let writes=0;const proxy:any={get:(ref:any)=>resourceBudget.firestore('reads',1,()=>tx.get(ref))};
  for(const name of ['set','update','delete'])proxy[name]=(...args:any[])=>{writes++;tx[name](...args);return proxy;};
  const result=await update(proxy);if(writes)await resourceBudget.firestore('writes',writes,async()=>undefined);return result;
 },options);
}) as typeof sdk.runTransaction;
