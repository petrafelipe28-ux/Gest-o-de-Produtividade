/**
 * Read-side reconciliation for the hybrid window. Pure and fail-closed.
 * Redis history is immutable at the boundary; Firestore contains new rows and
 * verified historical imports. Deletions must be explicit durable tombstones.
 * No I/O, runtime activation or SharePoint side effects.
 */
import {createHash} from 'node:crypto';

export type HybridRow={id:string;[key:string]:unknown};
export type HybridTombstone={id:string;deletedAt:string;boundaryId:string};
const validId=(id:unknown)=>typeof id==='string'&&id.length>0&&!id.includes('/');
function canonical(value:unknown):string{
 if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype)
  return '{'+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 throw Error('HYBRID_READ_INVALID_VALUE');
}
const digest=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
function index(rows:readonly HybridRow[],name:string){
 const result=new Map<string,HybridRow>();
 for(const row of rows){
  if(!row||!validId(row.id)||result.has(row.id))throw Error('HYBRID_READ_INVALID_'+name);
  digest(row);
  result.set(row.id,row);
 }
 return result;
}
export function reconcileHybridRows(input:{
 redisHistorical:readonly HybridRow[];
 firestoreRows:readonly HybridRow[];
 tombstones:readonly HybridTombstone[];
 boundaryId:string;
 sourceComplete:boolean;
 destinationComplete:boolean;
 tombstonesComplete:boolean;
}){
 if(!input.sourceComplete||!input.destinationComplete||!input.tombstonesComplete)
  throw Error('HYBRID_READ_INCOMPLETE_SOURCE');
 if(typeof input.boundaryId!=='string'||!/^[a-f0-9]{64}$/.test(input.boundaryId))
  throw Error('HYBRID_READ_INVALID_BOUNDARY');
 const redis=index(input.redisHistorical,'REDIS'),firestore=index(input.firestoreRows,'FIRESTORE');
 const deleted=new Set<string>();
 for(const t of input.tombstones){
  if(!t||!validId(t.id)||deleted.has(t.id)||t.boundaryId!==input.boundaryId||
    typeof t.deletedAt!=='string'||!Number.isFinite(Date.parse(t.deletedAt)))
   throw Error('HYBRID_READ_INVALID_TOMBSTONE');
  deleted.add(t.id);
 }
 let imported=0;
 for(const [id,row] of redis){
  const target=firestore.get(id);
  if(target){
   if(digest(row)!==digest(target))throw Error('HYBRID_READ_CONFLICT');
   imported++;
  }
 }
 // A tombstone suppresses both copies, including a historical Redis record
 // that has not yet been imported. Never infer deletion from an absent doc.
 const merged=new Map(redis);
 for(const [id,row] of firestore)merged.set(id,row);
 for(const id of deleted)merged.delete(id);
 return {rows:[...merged.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),
  historical:redis.size,imported,firestoreOnly:firestore.size-imported,
  tombstones:deleted.size};
}
