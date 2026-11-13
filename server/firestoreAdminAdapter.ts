/** Server-only adapter preserving existing modular call sites while using trusted Admin credentials. */
import { getApps, initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore as adminFirestore, FieldPath } from 'firebase-admin/firestore';
export function getFirestore(config: { projectId?: string } | null, databaseId?: string): any {
  const app = getApps().find(a=>a.name==='cd-backend') || initializeApp({credential:applicationDefault(), projectId:config?.projectId},'cd-backend');
  return databaseId ? adminFirestore(app,databaseId) : adminFirestore(app);
}
export const collection = (db:any, name:string) => db.collection(name);
export const doc = (db:any, ...parts:string[]) => parts.length ? db.doc(parts.join('/')) : db.doc();
const wrapDoc = (s:any):any => ({ id:s.id, ref:s.ref, exists:()=>s.exists, data:()=>s.data(), get:(field:string)=>s.get(field), _native:s });
const wrapQuery = (s:any):any => ({docs:s.docs.map(wrapDoc),empty:s.empty,size:s.size,forEach:(fn:any)=>s.docs.forEach((d:any)=>fn(wrapDoc(d)))});
export const getDoc = async (ref:any) => wrapDoc(await ref.get());
export const getDocFromServer = getDoc;
export const getDocs = async (ref:any) => wrapQuery(await ref.get());
export const getDocsFromServer = getDocs;
export const setDoc = (ref:any,data:any,options?:any) => options ? ref.set(data,options) : ref.set(data);
export const deleteDoc = (ref:any) => ref.delete();
export const writeBatch = (db:any) => db.batch();
export type QueryConstraint = (ref:any)=>any;
export const query = (ref:any,...constraints:QueryConstraint[]) => constraints.reduce((q,c)=>c(q),ref);
export const where = (field:any,op:any,value:any):QueryConstraint => ref=>ref.where(field,op,value);
export const orderBy = (field:any,direction?:any):QueryConstraint => ref=>ref.orderBy(field,direction);
export const limit = (n:number):QueryConstraint => ref=>ref.limit(n);
export const startAfter = (...values:any[]):QueryConstraint => ref=>ref.startAfter(...values.map(v=>v?._native || v));
export const documentId = () => FieldPath.documentId();
export const getCountFromServer = (ref:any) => ref.count().get();
export const runTransaction = (db:any,fn:any):Promise<any> => db.runTransaction((tx:any)=>fn({get:async(ref:any)=>wrapDoc(await tx.get(ref)),set:(...args:any[])=>tx.set(...args),delete:(ref:any)=>tx.delete(ref),update:(...args:any[])=>tx.update(...args)}));
