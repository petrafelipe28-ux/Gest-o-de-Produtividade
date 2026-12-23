/** Read-only authenticated Firestore audit, bounded by a stable document marker.
 * Firestore has no implicit collection-wide revision. The caller must provide
 * a durable monotonic revision that covers ALL relevant document mutations.
 */
import {loadCompleteHybridPages} from './hybridPaginatedSnapshot';
const fail=(reason:string)=>Object.assign(Error('HYBRID_FIRESTORE_AUDIT_BLOCKED: '+reason),{code:'HYBRID_FIRESTORE_AUDIT_BLOCKED',statusCode:503});
export type FirestoreAuditPort<T extends {id:string}>={
 authenticated():boolean;
 revision():Promise<string|null>;
 count():Promise<number>;
 page(afterId:string|null,limit:number):Promise<readonly T[]>;
};
export async function auditFirestoreCollection<T extends {id:string}>(
 port:FirestoreAuditPort<T>,options:{pageSize?:number;maxPages?:number;maxDocuments?:number}={}
){
 if(!port.authenticated())throw fail('identity_not_authenticated');
 const revision=async()=>{
  if(!port.authenticated())throw fail('identity_expired');
  const r=await port.revision();
  if(!port.authenticated())throw fail('identity_expired');
  if(typeof r!=='string'||!r)throw fail('missing_monotonic_revision');
  return r;
 };
 const maxDocuments=options.maxDocuments??200000;
 if(!Number.isSafeInteger(maxDocuments)||maxDocuments<1)throw fail('invalid_document_limit');
 // Fence the entire count + pagination + count window, not only pages.
 const initialRevision=await revision();
 const beforeCount=await port.count();
 if(!Number.isSafeInteger(beforeCount)||beforeCount<0)throw fail('invalid_source_count');
 if(beforeCount>maxDocuments)throw fail('document_limit_exceeded');
 let received=0;
 const snapshot=await loadCompleteHybridPages({
  revision,
  page:async(cursor,limit)=>{
   if(!port.authenticated())throw fail('identity_expired');
   if(await revision()!==initialRevision)throw fail('revision_changed_between_pages');
   const rows=await port.page(cursor,limit);
   if(await revision()!==initialRevision)throw fail('revision_changed_between_pages');
   if(!Array.isArray(rows)||rows.length>limit)throw fail('invalid_page');
   received+=rows.length;
   if(received>maxDocuments||received>beforeCount)throw fail('document_limit_exceeded');
   let last=cursor;
   for(const row of rows){
    // Firestore orders document names by UTF-8 bytes. JavaScript string
    // comparison uses UTF-16 code units, which differs for supplementary
    // characters and can reject a correctly ordered page.
    if(!row||typeof row.id!=='string'||!row.id||(last!==null&&Buffer.compare(Buffer.from(row.id,'utf8'),Buffer.from(last,'utf8'))<=0))throw fail('non_monotonic_document_ids');
    last=row.id;
   }
   return {rows,nextCursor:rows.length===limit?last:null};
  }
 },{pageSize:options.pageSize,maxPages:options.maxPages});
 if(!port.authenticated())throw fail('identity_expired');
 const afterCount=await port.count();
 const finalRevision=await revision();
 if(initialRevision!==snapshot.revision||finalRevision!==initialRevision)
  throw fail('revision_changed_during_count');
 if(!Number.isSafeInteger(afterCount)||afterCount!==beforeCount||snapshot.rows.length!==afterCount)
  throw fail('count_changed_or_incomplete');
 return snapshot;
}
