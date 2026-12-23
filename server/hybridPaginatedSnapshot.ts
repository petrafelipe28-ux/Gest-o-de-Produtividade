/**
 * Complete paginated snapshot adapter for hybrid recovery.
 * The source must expose a monotonic revision that changes for ANY mutation.
 * A second revision read fences concurrent writes during pagination.
 * This is transport-neutral; Firestore/Redis-specific readers remain pending.
 */
import type {HybridSnapshot} from './hybridRecoveryCoordinator';
export type SnapshotPage<T>={rows:readonly T[];nextCursor:string|null};
export type PaginatedSource<T>={
 revision():Promise<string>;
 // Digest must be computed by a trusted source over the full canonical snapshot.
 // A caller cannot substitute a hash of the paginated subset.
 digest?():Promise<string>;
 // Optional authoritative total; if provided, must remain stable across scan.
 count?():Promise<number>;
 page(cursor:string|null,limit:number):Promise<SnapshotPage<T>>;
};
const fail=(reason:string)=>Object.assign(Error('HYBRID_PAGE_BLOCKED: '+reason),{code:'HYBRID_PAGE_BLOCKED',statusCode:503});
export async function loadCompleteHybridPages<T extends {id:string}>(
 source:PaginatedSource<T>,opts:{pageSize?:number;maxPages?:number;maxRows?:number;requireCount?:boolean;requireDigest?:boolean}={}
):Promise<HybridSnapshot<T>>{
 const pageSize=opts.pageSize??250,maxPages=opts.maxPages??10000,maxRows=opts.maxRows??200000;
 if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000||
 !Number.isSafeInteger(maxPages)||maxPages<1||
 !Number.isSafeInteger(maxRows)||maxRows<1)throw fail('invalid_limits');
 if(opts.requireCount===true&&typeof source.count!=='function')throw fail('source_count_required');
 if(opts.requireDigest===true&&typeof source.digest!=='function')throw fail('source_digest_required');
 const before=await source.revision();
 if(typeof before!=='string'||!before)throw fail('missing_revision');
 const countBefore=source.count?await source.count():undefined;
 if(countBefore!==undefined&&(!Number.isSafeInteger(countBefore)||countBefore<0||countBefore>maxRows))throw fail('invalid_source_count');
 if(opts.requireCount===true&&countBefore===undefined)throw fail('source_count_required');
 const digestBefore=source.digest?await source.digest():undefined;
 if(digestBefore!==undefined&&!/^[a-f0-9]{64}$/.test(digestBefore))throw fail('invalid_digest');
 if(opts.requireDigest===true&&digestBefore===undefined)throw fail('source_digest_required');
 const rows:T[]=[],ids=new Set<string>(),cursors=new Set<string>();
 let cursor:string|null=null,done=false;
 for(let page=0;page<maxPages;page++){
  if(await source.revision()!==before)throw fail('source_changed_between_pages');
  const result=await source.page(cursor,pageSize);
  if(await source.revision()!==before)throw fail('source_changed_between_pages');
  if(!result||!Array.isArray(result.rows)||result.rows.length>pageSize||
    !(result.nextCursor===null||typeof result.nextCursor==='string'))
   throw fail('invalid_page');
  for(const row of result.rows){
   if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id))throw fail('duplicate_or_invalid_id');
   if(rows.length>=maxRows)throw fail('row_limit_exceeded');
   ids.add(row.id);rows.push(row);
  }
  if(result.nextCursor===null){done=true;break;}
  if(!result.rows.length||!result.nextCursor||cursors.has(result.nextCursor)||result.nextCursor===cursor)
   throw fail('pagination_cycle');
  cursors.add(result.nextCursor);cursor=result.nextCursor;
 }
 if(!done)throw fail('page_limit_exceeded');
 const after=await source.revision();
 if(before!==after)throw fail('source_changed_during_scan');
 const countAfter=source.count?await source.count():undefined;
 if(opts.requireCount===true&&countAfter===undefined)throw fail('source_count_required');
 if(countBefore!==countAfter)throw fail('source_count_changed_during_scan');
 if(countAfter!==undefined&&rows.length!==countAfter)throw fail('source_count_mismatch');
 const digestAfter=source.digest?await source.digest():undefined;
 if(opts.requireDigest===true&&digestAfter===undefined)throw fail('source_digest_required');
 if(digestBefore!==digestAfter)throw fail('source_digest_changed_during_scan');
 return {rows,revision:after,complete:true,...(digestAfter?{digest:digestAfter}:{})};
}
