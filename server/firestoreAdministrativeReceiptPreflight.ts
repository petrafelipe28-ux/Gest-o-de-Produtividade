/** Read-only migration gate for historical confirmation shapes.
 * No conversion, write, or silent repair: unsupported receipts block activation. */
export type ReceiptCompatibility={compatible:boolean;reason?:string;id?:string};
export function checkAdministrativeReceiptCompatibility(value:unknown):ReceiptCompatibility{
 if(!value||typeof value!=='object'||Array.isArray(value))return {compatible:false,reason:'INVALID_RECEIPT'};
 const receipt=value as Record<string,any>;
 if(typeof receipt.id!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(receipt.id))
  return {compatible:false,reason:'INVALID_ID'};
 if(typeof receipt.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(receipt.fingerprint))
  return {compatible:false,reason:'INVALID_FINGERPRINT',id:receipt.id};
 if(!Array.isArray(receipt.rows)||!receipt.response||!Array.isArray(receipt.response.lancamentos))
  return {compatible:false,reason:'UNSUPPORTED_RECEIPT_SHAPE',id:receipt.id};
 if(receipt.removedRows!==undefined&&!Array.isArray(receipt.removedRows))
  return {compatible:false,reason:'INVALID_REMOVAL_HISTORY',id:receipt.id};
 const rows=receipt.rows as Array<Record<string,unknown>>;
 const response=receipt.response.lancamentos as Array<Record<string,unknown>>;
 const removed=(receipt.removedRows||[]) as Array<Record<string,unknown>>;
 if([...rows,...response,...removed].some(row=>!row||typeof row!=='object'||Array.isArray(row)||
   typeof row.id!=='string'||!row.id)||
   rows.length!==response.length||
   new Set(rows.map(row=>row.id)).size!==rows.length||
   new Set(response.map(row=>row.id)).size!==response.length||
   new Set([...rows,...removed].map(row=>row.id)).size!==rows.length+removed.length||
   rows.some(row=>JSON.stringify(response.find(item=>item.id===row.id))!==JSON.stringify(row)))
  return {compatible:false,reason:'INCONSISTENT_RECEIPT',id:receipt.id};
 return {compatible:true,id:receipt.id};
}
export function auditAdministrativeReceiptCompatibility(receipts:readonly unknown[]){
 if(!Array.isArray(receipts))throw Error('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
 const results=receipts.map(checkAdministrativeReceiptCompatibility);
 const ids=results.filter(item=>item.id).map(item=>item.id);
 const duplicates=new Set(ids).size!==ids.length;
 return {compatible:!duplicates&&results.every(item=>item.compatible),
  checked:results.length,unsupported:results.filter(item=>!item.compatible),
  duplicateIds:duplicates};
}

/** Checks the exact operational snapshot without changing it or revealing receipt payloads. */
export async function inspectAdministrativeReceiptLedger(repository:{
 load(collection:'confirmacoes_lancamentos'):Promise<{revision:number;rows:unknown[]}>;
}){
 const snapshot=await repository.load('confirmacoes_lancamentos');
 const report=auditAdministrativeReceiptCompatibility(snapshot.rows);
 const counts:Record<string,number>={};
 for(const item of report.unsupported)counts[item.reason||'UNKNOWN']=(counts[item.reason||'UNKNOWN']||0)+1;
 return {compatible:report.compatible,revision:snapshot.revision,checked:report.checked,
  duplicateIds:report.duplicateIds,unsupportedCount:report.unsupported.length,
  reasons:counts};
}

import {validateOperationalIndexSnapshot} from './firestoreOperationalIndexIntegrity.ts';
import {prepareOperationalAliasRelease} from './firestoreOperationalAliasRelease.ts';
import {createHash} from 'node:crypto';

/** Read-only audit provenance validation. Rejects malformed historical removals. */
export function inspectAdministrativeRemovalAudits(value:readonly unknown[]){
 if(!Array.isArray(value))return {compatible:false,checked:0,reason:'INVALID_AUDIT_LEDGER'};
 const seen=new Set<string>();
 for(const item of value){
  if(!item||typeof item!=='object'||Array.isArray(item))return {compatible:false,checked:value.length,reason:'CORRUPT_AUDIT'};
  const audit=item as Record<string,any>;
  if(typeof audit.id!=='string'||!audit.id||seen.has(audit.id)||
     typeof audit.operatorId!=='string'||!audit.operatorId||
     typeof audit.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(audit.fingerprint)||
     !Array.isArray(audit.ids)||!Array.isArray(audit.removed)||!Array.isArray(audit.releasedAliases)||
     audit.ids.length!==audit.removed.length||
     audit.ids.some((id:unknown)=>typeof id!=='string'||!id)||
     new Set(audit.ids).size!==audit.ids.length)
   return {compatible:false,checked:value.length,reason:'CORRUPT_AUDIT'};
  seen.add(audit.id);
  const rows=audit.removed;
  if(rows.some((row:any)=>!row||typeof row.id!=='string'||row.separador_id!==audit.operatorId||
    typeof row.caixa!=='string'||typeof row.pedido!=='string')||
    JSON.stringify([...audit.ids].sort())!==JSON.stringify(rows.map((row:any)=>row.id).sort())||
    createHash('sha256').update(JSON.stringify([audit.operatorId,[...audit.ids].sort()])).digest('hex')!==audit.fingerprint)
   return {compatible:false,checked:value.length,reason:'CORRUPT_AUDIT'};
  try{
   if(JSON.stringify(prepareOperationalAliasRelease(rows,audit.ids))!==JSON.stringify(audit.releasedAliases))
    return {compatible:false,checked:value.length,reason:'CORRUPT_AUDIT'};
  }catch{return {compatible:false,checked:value.length,reason:'CORRUPT_AUDIT'};}
 }
 return {compatible:true,checked:value.length};
}

/** Dry-run inventory: never returns original receipt contents or performs writes. */
export async function buildAdministrativeRemovalReadinessReport(repository:{
 load(collection:'lancamentos'|'indices_deduplicacao'|'confirmacoes_lancamentos'|'auditorias_retiradas'):Promise<{revision:number;rows:unknown[]}>;
}){
 const names=['lancamentos','indices_deduplicacao','confirmacoes_lancamentos','auditorias_retiradas'] as const;
 const snapshots=await Promise.all(names.map(name=>repository.load(name)));
 const receipts=auditAdministrativeReceiptCompatibility(snapshots[2].rows);
 const audits=inspectAdministrativeRemovalAudits(snapshots[3].rows);
 let indexCompatible=true;
 let indexFailureReason:string|undefined;
 try {validateOperationalIndexSnapshot(snapshots[0].rows as any,snapshots[1].rows as any);}
 catch(error){indexCompatible=false;indexFailureReason=error instanceof Error?error.message:'FIRESTORE_OPERATIONAL_CORRUPT_INDEX';}
 // Reconcile historical removals against receipt provenance, without exposing row payloads.
 const receiptRemoved=new Map<string,string>();
 let provenanceCompatible=true;
 let provenanceFailureReason:string|undefined;
 for(const receipt of snapshots[2].rows as any[]){
  if(!receipt||!Array.isArray(receipt.removedRows))continue;
  for(const row of receipt.removedRows){
   if(!row||typeof row.id!=='string'||receiptRemoved.has(row.id)){
    provenanceCompatible=false;provenanceFailureReason='DUPLICATE_REMOVED_PROVENANCE';break;
   }
   receiptRemoved.set(row.id,JSON.stringify(row));
  }
  if(!provenanceCompatible)break;
 }
 const auditRemoved=new Map<string,string>();
 if(provenanceCompatible&&audits.compatible){
  for(const audit of snapshots[3].rows as any[]){
   for(const row of audit.removed){
    if(auditRemoved.has(row.id)){
     provenanceCompatible=false;provenanceFailureReason='DUPLICATE_AUDIT_REMOVAL';break;
    }
    auditRemoved.set(row.id,JSON.stringify(row));
   }
   if(!provenanceCompatible)break;
  }
 }
 if(provenanceCompatible&&audits.compatible&&receipts.compatible){
  if(receiptRemoved.size!==auditRemoved.size||
     [...receiptRemoved].some(([id,row])=>auditRemoved.get(id)!==row)){
   provenanceCompatible=false;provenanceFailureReason='AUDIT_RECEIPT_PROVENANCE_MISMATCH';
  }
 }
 const reasons:Record<string,number>={};
 for(const item of receipts.unsupported)reasons[item.reason||'UNKNOWN']=(reasons[item.reason||'UNKNOWN']||0)+1;
 const revisions=Object.fromEntries(names.map((name,i)=>[name,snapshots[i].revision]));
 const counts=Object.fromEntries(names.map((name,i)=>[name,snapshots[i].rows.length]));
 return {readyForRemoval:false,reason:'PRODUCTION_GUARD_AND_SHAREPOINT_PENDING',
  indexCompatible,indexFailureReason,auditCompatible:audits.compatible,
  provenanceCompatible,provenanceFailureReason,
  auditFailureReason:'reason' in audits?audits.reason:undefined,
  receiptCompatible:receipts.compatible,receiptUnsupported:receipts.unsupported.length,
  receiptReasons:reasons,duplicateReceiptIds:receipts.duplicateIds,revisions,counts};
}
