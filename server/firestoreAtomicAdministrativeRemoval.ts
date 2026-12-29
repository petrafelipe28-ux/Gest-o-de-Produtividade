import {createHash} from 'node:crypto';
import {createOperationalRepository} from './firestoreOperationalRepository.ts';
import {prepareOperationalAliasRelease} from './firestoreOperationalAliasRelease.ts';
import {validateOperationalIndexSnapshot} from './firestoreOperationalIndexIntegrity.ts';

type Repository=ReturnType<typeof createOperationalRepository>;
type Row={id:string;caixa:string;pedido:string;separador_id:string;autor?:string};
type Receipt={id:string;fingerprint:string;response:{lancamentos:Row[];totalInserted?:number};rows:Row[];removedRows?:Row[]}&Record<string,unknown>;
const fail=(code:string):never=>{throw Error(code);};

/** Isolated administrative primitive. No production route or SharePoint side effects.
 * Only receipts with full original row provenance are accepted. */
export function createAtomicAdministrativeRemoval(repository:Repository){
 return {async remove(input:{
  operationId:string;operatorId:string;ids:string[];
  expectedRevisions:{lancamentos:number;indices_deduplicacao:number;confirmacoes_lancamentos:number;auditorias_retiradas:number};
 }){
  const {operationId,operatorId,ids,expectedRevisions:rev}=input;
  if(!/^[a-zA-Z0-9_-]{16,100}$/.test(operationId||'')||!operatorId||
     !Array.isArray(ids)||!ids.length||ids.length>500||ids.some(id=>typeof id!=='string'||!id)||
     new Set(ids).size!==ids.length||
     !rev||Object.values(rev).length!==4||Object.values(rev).some(n=>!Number.isSafeInteger(n)||n<0))
   fail('FIRESTORE_OPERATIONAL_INVALID_REMOVAL');
  const snapshots=await Promise.all([
   repository.load('lancamentos'),repository.load('indices_deduplicacao'),
   repository.load('confirmacoes_lancamentos'),repository.load('auditorias_retiradas')
  ]);
  const [live,index,receipts,audits]=snapshots;
  const fingerprint=createHash('sha256').update(JSON.stringify([operatorId,[...ids].sort()])).digest('hex');
  const existing=audits.rows.find((r:any)=>r?.id===operationId) as any;
  if(existing){
   if(existing.fingerprint!==fingerprint)fail('FIRESTORE_OPERATIONAL_REMOVAL_ID_REUSED');
   // No replay without checking all four ledgers and their revision consistency.
   if(Object.entries(rev).some(([name,value])=>snapshots[
    ['lancamentos','indices_deduplicacao','confirmacoes_lancamentos','auditorias_retiradas'].indexOf(name)
   ]?.revision!==value))fail('FIRESTORE_OPERATIONAL_CONFLICT');
   return {replayed:true,removed:structuredClone(existing.removed)};
  }
  if(live.revision!==rev.lancamentos||index.revision!==rev.indices_deduplicacao||
     receipts.revision!==rev.confirmacoes_lancamentos||audits.revision!==rev.auditorias_retiradas)
   fail('FIRESTORE_OPERATIONAL_CONFLICT');
  const rows=live.rows as Row[],ledger=index.rows as {id:string;ownerId:string}[];
  validateOperationalIndexSnapshot(rows,ledger);
  const selected=new Set(ids);
  const removed=rows.filter(r=>selected.has(r.id));
  if(removed.length!==ids.length||removed.some(r=>r.separador_id!==operatorId||
     r.autor!=='Importação administrativa (contingência)'))
   fail('FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED');
  const release=prepareOperationalAliasRelease(rows,ids);
  const releaseSet=new Set(release.map(a=>a.alias));
  if(release.some(a=>ledger.find(entry=>entry.id===a.alias)?.ownerId!==a.ownerId))
   fail('FIRESTORE_OPERATIONAL_CORRUPT_INDEX');
  const updated=structuredClone(receipts.rows) as Receipt[];
  const found=new Set<string>();
  for(const receipt of updated){
   if(!receipt||typeof receipt.id!=='string'||typeof receipt.fingerprint!=='string'||
      !Array.isArray(receipt.rows)||!Array.isArray(receipt.response?.lancamentos)||
      (receipt.removedRows!==undefined&&!Array.isArray(receipt.removedRows)))
    fail('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
   const matches=receipt.rows.filter(r=>selected.has(r.id));
   if(!matches.length)continue;
   const responseIds=new Set(receipt.response.lancamentos.map(r=>r.id));
   for(const row of matches){
    if(found.has(row.id)||!responseIds.has(row.id)||
       JSON.stringify(rows.find(r=>r.id===row.id))!==JSON.stringify(row))
     fail('FIRESTORE_OPERATIONAL_RECEIPT_MISMATCH');
    found.add(row.id);
   }
   receipt.rows=receipt.rows.filter(r=>!selected.has(r.id));
   receipt.removedRows=[...(receipt.removedRows||[]),...matches];
   receipt.response={...receipt.response,
    lancamentos:receipt.response.lancamentos.filter(r=>!selected.has(r.id)),
    totalInserted:receipt.rows.length};
  }
  if(found.size!==selected.size)fail('FIRESTORE_OPERATIONAL_RECEIPT_MISMATCH');
  if(audits.rows.some((r:any)=>!r||typeof r.id!=='string'||r.id===operationId))
   fail('FIRESTORE_OPERATIONAL_CORRUPT_AUDIT');
  const audit={id:operationId,operatorId,ids:[...ids].sort(),fingerprint,
   removed:structuredClone(removed),releasedAliases:release,at:new Date().toISOString()};
  await repository.replaceBatch([
   {collection:'lancamentos',expectedRevision:rev.lancamentos,rows:rows.filter(r=>!selected.has(r.id))},
   {collection:'indices_deduplicacao',expectedRevision:rev.indices_deduplicacao,rows:ledger.filter(r=>!releaseSet.has(r.id))},
   {collection:'confirmacoes_lancamentos',expectedRevision:rev.confirmacoes_lancamentos,rows:updated},
   {collection:'auditorias_retiradas',expectedRevision:rev.auditorias_retiradas,rows:[...audits.rows,audit]}
  ]);
  return {replayed:false,removed};
 }};
}
