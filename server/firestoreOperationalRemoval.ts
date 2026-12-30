import {createOperationalRepository} from './firestoreOperationalRepository.ts';

type Repository=ReturnType<typeof createOperationalRepository>;
type Row=Record<string,unknown> & {id:string;separador_id:string};
/** Atomic, revision-checked administrative removal; caller authorizes and audits.
 * Never falls back to Redis or silently removes unrelated records. */
export function createOperationalRemovalService(repository:Repository){
 return {
  async remove(input:{ids:string[];operatorId:string;expectedRevision:number}){
   const {ids,operatorId,expectedRevision}=input;
   if(!Array.isArray(ids)||ids.length===0||ids.length>500||
      ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||
      typeof operatorId!=='string'||!operatorId||
      !Number.isSafeInteger(expectedRevision)||expectedRevision<0)
    throw Error('FIRESTORE_OPERATIONAL_INVALID_REMOVAL');
   const snapshot=await repository.load('lancamentos');
   if(snapshot.revision!==expectedRevision)
    throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   const rows=snapshot.rows as Row[];
   if(rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
      typeof row.id!=='string'||typeof row.separador_id!=='string')||
      new Set(rows.map(row=>row.id)).size!==rows.length)
    throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
   const selected=new Set(ids);
   const removed=rows.filter(row=>selected.has(row.id));
   if(removed.length!==ids.length||removed.some(row=>row.separador_id!==operatorId))
    throw Error('FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED');
   const committed=await repository.replace('lancamentos',expectedRevision,rows.filter(row=>!selected.has(row.id)));
   return {...committed,removed};
  }
 };
}
