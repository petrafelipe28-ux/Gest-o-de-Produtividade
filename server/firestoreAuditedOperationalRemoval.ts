import {createHash} from 'node:crypto';
import {createOperationalRepository} from './firestoreOperationalRepository.ts';
import {prepareOperationalAliasRelease} from './firestoreOperationalAliasRelease.ts';

type Repository=ReturnType<typeof createOperationalRepository>;
type Row=Record<string,unknown> & {id:string;separador_id:string};
type Audit=Record<string,unknown> & {id:string;fingerprint:string;removed:Row[]};
function conflict():Error{return Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});}
/** Audit and removal commit together; does not yet replace legacy receipt/alias checks. */
export function createAuditedOperationalRemovalService(repository:Repository){
 return {
  async remove(input:{operationId:string;ids:string[];operatorId:string;expectedRevision:number;expectedAuditRevision:number}){
   const {operationId,ids,operatorId,expectedRevision,expectedAuditRevision}=input;
   if(typeof operationId!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(operationId)||
      !Array.isArray(ids)||ids.length===0||ids.length>500||
      ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||
      typeof operatorId!=='string'||!operatorId||
      !Number.isSafeInteger(expectedRevision)||expectedRevision<0||
      !Number.isSafeInteger(expectedAuditRevision)||expectedAuditRevision<0)
    throw Error('FIRESTORE_OPERATIONAL_INVALID_REMOVAL');
   const sorted=[...ids].sort();
   const fingerprint=createHash('sha256').update(JSON.stringify([operatorId,sorted])).digest('hex');
   const auditSnapshot=await repository.load('auditorias_retiradas');
   const audits=auditSnapshot.rows as Audit[];
   if(audits.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
      typeof row.id!=='string'||typeof row.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(row.fingerprint)||
      !Array.isArray(row.removed)||
      row.removed.some(item=>!item||typeof item!=='object'||Array.isArray(item)||typeof item.id!=='string'||typeof item.separador_id!=='string')||
      typeof row.operatorId!=='string'||!Array.isArray(row.ids)||
      row.ids.some(id=>typeof id!=='string'||!id)||new Set(row.ids).size!==row.ids.length||
      row.removed.length!==row.ids.length||
      row.removed.some(item=>item.separador_id!==row.operatorId)||
      JSON.stringify([...row.ids].sort())!==JSON.stringify(row.removed.map(item=>item.id).sort())||
      createHash('sha256').update(JSON.stringify([row.operatorId,[...row.ids].sort()])).digest('hex')!==row.fingerprint)||new Set(audits.map(row=>row.id)).size!==audits.length)
    throw Error('FIRESTORE_OPERATIONAL_CORRUPT_AUDIT');
   // Never replay a ledger whose release plan disagrees with the removed rows.
   for(const row of audits){
    if(!Array.isArray(row.releasedAliases)||
       row.removed.some(item=>typeof item.caixa!=='string'||typeof item.pedido!=='string'))
     throw Error('FIRESTORE_OPERATIONAL_CORRUPT_AUDIT');
    const expected=prepareOperationalAliasRelease(row.removed as Array<Row & {caixa:string;pedido:string}>,row.ids as string[]);
    if(JSON.stringify(row.releasedAliases)!==JSON.stringify(expected))
     throw Error('FIRESTORE_OPERATIONAL_CORRUPT_AUDIT');
   }
   const prior=audits.find(row=>row.id===operationId);
   if(prior){
    if(prior.fingerprint!==fingerprint)throw Error('FIRESTORE_OPERATIONAL_REMOVAL_ID_REUSED');
    return {replayed:true,removed:structuredClone(prior.removed)};
   }
   if(auditSnapshot.revision!==expectedAuditRevision)throw conflict();
   const snapshot=await repository.load('lancamentos');
   if(snapshot.revision!==expectedRevision)throw conflict();
   const rows=snapshot.rows as Row[];
   if(rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
      typeof row.id!=='string'||typeof row.separador_id!=='string')||
      new Set(rows.map(row=>row.id)).size!==rows.length)
    throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
   const selected=new Set(ids),removed=rows.filter(row=>selected.has(row.id));
   if(removed.length!==ids.length||removed.some(row=>row.separador_id!==operatorId))
    throw Error('FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED');
   // Fail closed if any scanner alias is shared by another operational row.
   // The resulting release plan is an audit artifact, not yet a mutation of
   // the authoritative receipt/alias ledger.
   if(rows.some(row=>typeof row.caixa!=='string'||typeof row.pedido!=='string'))
    throw Error('FIRESTORE_OPERATIONAL_CORRUPT_ALIAS_SOURCE');
   const releasedAliases=prepareOperationalAliasRelease(rows as Array<Row & {caixa:string;pedido:string}>,ids);
   const audit={id:operationId,fingerprint,operatorId,ids:sorted,removed:structuredClone(removed),releasedAliases};
   try{
    await repository.replaceBatch([
     {collection:'lancamentos',expectedRevision,rows:rows.filter(row=>!selected.has(row.id))},
     {collection:'auditorias_retiradas',expectedRevision:expectedAuditRevision,rows:[...audits,audit]}
    ]);
   }catch(error){
    if((error as {code?:string})?.code!=='FIRESTORE_OPERATIONAL_CONFLICT')throw error;
    const latest=await repository.load('auditorias_retiradas');
    // A conflicting writer may have changed the ledger: validate the entire
   // authoritative snapshot before accepting a replay, not only the winner ID.
   const latestAudits=latest.rows as Audit[];
   if(latestAudits.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
      typeof row.id!=='string'||typeof row.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(row.fingerprint)||
      !Array.isArray(row.removed)||typeof row.operatorId!=='string'||!Array.isArray(row.ids)||
      row.ids.some(id=>typeof id!=='string'||!id)||new Set(row.ids).size!==row.ids.length||
      row.removed.length!==row.ids.length||
      row.removed.some(item=>!item||typeof item!=='object'||Array.isArray(item)||
       typeof item.id!=='string'||item.separador_id!==row.operatorId)||
      JSON.stringify([...row.ids].sort())!==JSON.stringify(row.removed.map(item=>item.id).sort())||
      createHash('sha256').update(JSON.stringify([row.operatorId,[...row.ids].sort()])).digest('hex')!==row.fingerprint)||
      new Set(latestAudits.map(row=>row.id)).size!==latestAudits.length)
    throw Error('FIRESTORE_OPERATIONAL_CORRUPT_AUDIT');
   const replay=latestAudits.find(row=>row.id===operationId);
    if(!replay)throw error;
    if(replay.fingerprint!==fingerprint)throw Error('FIRESTORE_OPERATIONAL_REMOVAL_ID_REUSED');
    return {replayed:true,removed:structuredClone(replay.removed)};
   }
   return {replayed:false,removed};
  }
 };
}
