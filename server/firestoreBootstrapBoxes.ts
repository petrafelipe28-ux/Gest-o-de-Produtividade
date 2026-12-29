const canonical=(value:unknown):string=>JSON.stringify(normalize(value));
function normalize(value:any):any{
 if(Array.isArray(value))return value.map(normalize);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])]));
 return value;
}
/** Never overwrite a nonempty operational box collection with a candidate snapshot. */
export function reconcileBootstrapBoxes<T extends {id:string}>(operational:readonly T[],candidate:readonly T[]):T[]{
 if(!Array.isArray(operational)||!Array.isArray(candidate))throw Error('FIRESTORE_BOX_CANDIDATE_INVALID');
 const ids=new Set<string>();
 for(const row of candidate){
  if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id))throw Error('FIRESTORE_BOX_CANDIDATE_INVALID');
  ids.add(row.id);
 }
 if(!operational.length)return [...candidate];
 const current=new Map<string,string>();
 for(const row of operational){
  if(!row||typeof row.id!=='string'||!row.id||current.has(row.id))
   throw Error('FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT');
  current.set(row.id,canonical(row));
 }
 if(current.size!==candidate.length||candidate.some(row=>current.get(row.id)!==JSON.stringify(row)))
  throw Error('FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT');
 return [...operational];
}
