/** Read-only authenticated Firestore audit, bounded by a stable document marker.
 * Firestore has no implicit collection-wide revision. The caller must provide
 * a durable monotonic revision that covers ALL relevant document mutations.
 */
import {loadCompleteHybridPages} from './hybridPaginatedSnapshot';
const fail=(reason:string)=>Object.assign(Error('HYBRID_FIRESTORE_AUDIT_BLOCKED: '+reason),{code:'HYBRID_FIRESTORE_AUDIT_BLOCKED',statusCode:503});
export type FirestoreAuditPort<T extends {id:string}>={
 authenticated():boolean;
 revision():Promise<string|null>;
 page(afterId:string|null,limit:number):Promise<readonly T[]>;
};
export async function auditFirestoreCollection<T extends {id:string}>(
 port:FirestoreAuditPort<T>,options:{pageSize?:number;maxPages?:number}={}
){
 if(!port.authenticated())throw fail('identity_not_authenticated');
 const revision=async()=>{
  if(!port.authenticated())throw fail('identity_expired');
  const r=await port.revision();
  if(typeof r!=='string'||!r)throw fail('missing_monotonic_revision');
  return r;
 };
 return loadCompleteHybridPages({
  revision,
  page:async(cursor,limit)=>{
   if(!port.authenticated())throw fail('identity_expired');
   const rows=await port.page(cursor,limit);
   if(!Array.isArray(rows)||rows.length>limit)throw fail('invalid_page');
   let last=cursor;
   for(const row of rows){
    if(!row||typeof row.id!=='string'||!row.id||(last!==null&&row.id<=last))throw fail('non_monotonic_document_ids');
    last=row.id;
   }
   return {rows,nextCursor:rows.length===limit?last:null};
  }
 },options);
}
