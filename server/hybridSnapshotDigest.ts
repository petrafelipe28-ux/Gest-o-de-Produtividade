/** Deterministic full-snapshot digest for offline migration verification.
 * This is NOT a cutover certificate: the caller must independently prove
 * authenticated, complete, revision-stable source enumeration.
 */
import {createHash} from 'node:crypto';
const fail=(reason:string)=>Object.assign(Error('HYBRID_DIGEST_BLOCKED: '+reason),{code:'HYBRID_DIGEST_BLOCKED',statusCode:503});
function canonical(value:unknown):string{
 if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype){
  const entries=Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0);
  return '{'+entries.map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 }
 throw fail('invalid_value');
}
export function digestCompleteHybridRows(rows:readonly {id:string;[key:string]:unknown}[],proof:{authenticated:true;complete:true;revisionStable:true}):string{
 if(proof?.authenticated!==true||proof?.complete!==true||proof?.revisionStable!==true)throw fail('unverified_snapshot');
 if(!Array.isArray(rows))throw fail('invalid_rows');
 const sorted=[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 let previous:string|null=null;
 const hash=createHash('sha256').update('hybrid-full-snapshot-v1\\n');
 for(const row of sorted){
  if(!row||typeof row.id!=='string'||!row.id||row.id.includes('/')||row.id===previous)throw fail('invalid_or_duplicate_id');
  previous=row.id;
  const encoded=canonical(row);
  hash.update(String(Buffer.byteLength(encoded))).update(':').update(encoded).update('\\n');
 }
 return hash.digest('hex');
}
