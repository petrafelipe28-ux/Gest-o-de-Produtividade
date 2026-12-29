/**
 * Real Redis journal adapter for hybrid recovery preparation.
 * This is a read-only PARTIAL historical source: the contingency journal is
 * NOT the full legacy launch database. Never use its output alone to certify
 * a cutover boundary or grant write authority.
 */
import {auditHistoricalContingencyJournal} from './redis';
import type {HybridRow} from './hybridReadReconciliation';

const fail=(reason:string)=>Object.assign(new Error('HYBRID_HISTORY_BLOCKED: '+reason),{code:'HYBRID_HISTORY_BLOCKED',statusCode:503});
type JournalReceipt={rows:unknown[];removedRows?:unknown[];fingerprint:string;response:unknown;tempos:unknown[]};
export type HybridHistoricalJournalResult={
 rows:HybridRow[];revision:string;receiptCount:number;completeJournal:true;
 completeHistoricalDatabase:false;source:'redis-contingency-journal';
};

/** Enumerate actual Redis receipts with revision-stable HSCAN. No writes. */
export async function readHistoricalJournalRows():Promise<HybridHistoricalJournalResult>{
 const audit=await auditHistoricalContingencyJournal();
 if(audit.complete!==true||!audit.revision)throw fail('journal_incomplete');
 const rows=new Map<string,HybridRow>();
 const removed=new Set<string>();
 for(const entry of audit.receipts){
  const receipt=entry.receipt as JournalReceipt;
  if(!receipt||!Array.isArray(receipt.rows)||
     (receipt.removedRows!==undefined&&!Array.isArray(receipt.removedRows)))throw fail('invalid_receipt');
  for(const item of receipt.removedRows||[]){
   const row=item as HybridRow;
   if(!row||typeof row.id!=='string'||!row.id)throw fail('invalid_removed_row');
   removed.add(row.id);
  }
  for(const item of receipt.rows){
   const row=item as HybridRow;
   if(!row||typeof row.id!=='string'||!row.id||row.id.includes('/'))throw fail('invalid_row');
   const prior=rows.get(row.id);
   if(prior&&JSON.stringify(prior)!==JSON.stringify(row))throw fail('conflicting_journal_rows');
   rows.set(row.id,row);
  }
 }
 for(const id of removed)rows.delete(id);
 return {rows:[...rows.values()].sort((a,b)=>a.id.localeCompare(b.id)),revision:audit.revision,
  receiptCount:audit.receipts.length,completeJournal:true,completeHistoricalDatabase:false,
  source:'redis-contingency-journal'};
}
