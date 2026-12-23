/**
 * Read-only Upstash receipt scan for migration audit. No write commands.
 * The Redis journal revision is checked before and after HSCAN; receipts are
 * returned without claiming that the journal alone is the full historical DB.
 */
// Callers pass the authenticated Redis client; no implicit connection on import.
const JOURNAL='upstash:lancamentos:contingencia:v1';
const fail=(reason:string)=>Object.assign(Error('HYBRID_REDIS_AUDIT_BLOCKED: '+reason),{code:'HYBRID_REDIS_AUDIT_BLOCKED',statusCode:503});
type RedisAuditClient={
 hget(key:string,field:string):Promise<string|null>;
 hscan(key:string,cursor:string,match:'MATCH',pattern:'r:*',count:'COUNT',size:256):Promise<[string,string[]]>;
};
export async function scanRedisJournalReceipts(
 client:RedisAuditClient|null,
 options:{maxPages?:number;maxReceipts?:number}={}
){
 if(!client)throw fail('redis_unavailable');
 const maxPages=options.maxPages??2000,maxReceipts=options.maxReceipts??200000;
 if(!Number.isSafeInteger(maxPages)||maxPages<1||!Number.isSafeInteger(maxReceipts)||maxReceipts<1)
  throw fail('invalid_limits');
 const before=await client.hget(JOURNAL,'__revision');
 if(!before||!/^\d+$/.test(String(before)))throw fail('missing_revision');
 const receipts=new Map<string,unknown>(),cursors=new Set<string>();
 let cursor='0',done=false;
 for(let n=0;n<maxPages;n++){
  const [next,fields]=await client.hscan(JOURNAL,cursor,'MATCH','r:*','COUNT',256);
  if(typeof next!=='string'||!Array.isArray(fields)||fields.length%2!==0)throw fail('invalid_scan_page');
  for(let i=0;i<fields.length;i+=2){
   const key=fields[i];
   if(!key.startsWith('r:')||key.length<=2||receipts.has(key))throw fail('duplicate_or_invalid_receipt');
   let receipt:unknown;
   try{receipt=JSON.parse(fields[i+1]);}catch{throw fail('invalid_receipt_json');}
   const r=receipt as {fingerprint?:unknown;rows?:unknown;tempos?:unknown;response?:unknown};
   if(!r||typeof r.fingerprint!=='string'||!Array.isArray(r.rows)||!Array.isArray(r.tempos)||!r.response)
    throw fail('invalid_receipt');
   receipts.set(key,receipt);
   if(receipts.size>maxReceipts)throw fail('receipt_limit_exceeded');
  }
  if(next==='0'){done=true;break;}
  if(!next||next===cursor||cursors.has(next))throw fail('scan_cycle');
  cursors.add(next);cursor=next;
 }
 if(!done)throw fail('page_limit_exceeded');
 const after=await client.hget(JOURNAL,'__revision');
 if(before!==after)throw fail('revision_changed_during_scan');
 return {revision:after,receipts:[...receipts].sort(([a],[b])=>a.localeCompare(b)).map(([key,receipt])=>({key,receipt})),complete:true as const};
}
