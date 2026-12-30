import {createOperationalRepository} from './firestoreOperationalRepository.ts';

type Repository=ReturnType<typeof createOperationalRepository>;
type RecordRow=Record<string,unknown>;
/** Atomic reassignment of a group of launches in one CAS, without Redis or partial commits.
 * Authorization, operator lookup and business-specific eligibility must be validated by the caller.
 * This primitive does not expose an HTTP route and is not enabled in production. */
export function createOperationalTransferService(repository:Repository){
 return {
  async transfer(input:{ids:string[];fromOperatorId:string;toOperatorId:string;expectedRevision:number}){
   const {ids,fromOperatorId,toOperatorId,expectedRevision}=input;
   if(!Array.isArray(ids)||ids.length===0||ids.length>500||ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||
      typeof fromOperatorId!=='string'||!fromOperatorId||typeof toOperatorId!=='string'||!toOperatorId||
      fromOperatorId===toOperatorId||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)
    throw Error('FIRESTORE_OPERATIONAL_INVALID_TRANSFER');
   const current=await repository.load('lancamentos');
   if(current.revision!==expectedRevision)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   const rows=current.rows as Array<RecordRow & {id:string;separador_id:string}>;
   if(rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||typeof row.id!=='string'||typeof row.separador_id!=='string')||
      new Set(rows.map(row=>row.id)).size!==rows.length)throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
   const selected=new Set(ids);
   const matching=rows.filter(row=>selected.has(row.id));
   if(matching.length!==ids.length||matching.some(row=>row.separador_id!==fromOperatorId))
    throw Error('FIRESTORE_OPERATIONAL_TRANSFER_PRECONDITION_FAILED');
   return repository.replace('lancamentos',expectedRevision,rows.map(row=>selected.has(row.id)?{...row,separador_id:toOperatorId}:row));
  }
 };
}
