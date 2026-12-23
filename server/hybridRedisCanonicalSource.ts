/** Read-only canonical Redis launch partitions, independent of legacy recovery writes. */
import {createHash} from 'node:crypto';
import {getRedisClient} from './redis';
import type {HybridRow} from './hybridReadReconciliation';
const MANIFEST='upstash:lancamentos:months:v1';
const fail=(reason:string)=>Object.assign(Error('HYBRID_REDIS_CANONICAL_BLOCKED: '+reason),{code:'HYBRID_REDIS_CANONICAL_BLOCKED',statusCode:503});
export type CanonicalReadPort={get(key:string):Promise<string|null>};
const month=(r:HybridRow)=>typeof r.data==='string'&&/^\d{4}-(0[1-9]|1[0-2])/.test(r.data)?r.data.slice(0,7):'sem-data';
export async function readCanonicalRedisHistory(port:CanonicalReadPort|null,limits:{maxParts?:number;maxRows?:number}={}){
 if(!port)throw fail('redis_unavailable');
 const maxParts=limits.maxParts??500,maxRows=limits.maxRows??250000;
 if(!Number.isSafeInteger(maxParts)||maxParts<1||!Number.isSafeInteger(maxRows)||maxRows<1)throw fail('invalid_limits');
 const initial=await port.get(MANIFEST);
 if(initial===null)throw fail('manifest_missing_no_proven_empty_history');
 let manifest:{version:number;parts:Array<{month:string;key:string;count:number}>};
 try{manifest=JSON.parse(initial);}catch{throw fail('invalid_manifest_json');}
 if(manifest?.version!==1||!Array.isArray(manifest.parts)||manifest.parts.length>maxParts)throw fail('invalid_manifest');
 const rows:HybridRow[]=[],ids=new Set<string>(),months=new Set<string>();
 for(const part of manifest.parts){
  if(!part||typeof part.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$|^sem-data$/.test(part.month)||
   typeof part.key!=='string'||!new RegExp('^upstash:lancamentos:month:'+part.month+':[a-f0-9]{64}$').test(part.key)||
   !Number.isSafeInteger(part.count)||part.count<0||months.has(part.month))throw fail('invalid_partition_metadata');
  months.add(part.month);
  if(rows.length+part.count>maxRows)throw fail('row_limit_exceeded');
  const raw=await port.get(part.key);
  if(raw===null)throw fail('missing_partition_'+part.month);
  const digest=createHash('sha256').update(raw).digest('hex');
  if(!part.key.endsWith(':'+digest))throw fail('partition_digest_mismatch_'+part.month);
  let batch:HybridRow[];
  try{batch=JSON.parse(raw);}catch{throw fail('invalid_partition_json');}
  if(!Array.isArray(batch)||batch.length!==part.count)throw fail('partition_count_mismatch');
  let previous='';
  for(const row of batch){
   if(!row||typeof row.id!=='string'||!row.id||row.id.includes('/')||month(row)!==part.month||
    (previous!==''&&row.id<=previous)||ids.has(row.id))throw fail('invalid_or_duplicate_row');
   ids.add(row.id);previous=row.id;rows.push(row);
  }
 }
 if(await port.get(MANIFEST)!==initial)throw fail('manifest_changed_during_scan');
 return {rows:rows.sort((a,b)=>a.id.localeCompare(b.id)),count:rows.length,parts:manifest.parts.length,
  manifestDigest:createHash('sha256').update(initial).digest('hex'),completeCanonicalPartitions:true as const,
  completeHistoricalDatabase:false as const,source:'redis-canonical-partitions' as const};
}
/** Authenticated Redis client; no PERSIST, SET, recovery, or mutation calls. */
export async function auditCanonicalRedisHistory(){return readCanonicalRedisHistory(getRedisClient());}
