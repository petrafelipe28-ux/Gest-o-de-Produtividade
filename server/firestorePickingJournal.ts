import {doc,runTransaction,getDocFromServer} from './firestoreBudget';
import {getFirestoreDb} from './firebase';
import {prepareHybridRevisionBump} from './hybridTransactionalRevision';
import {assertHybridRevisionCoverage} from './hybridRevisionCoverage';
import {currentMigrationCertificate} from './migrationAuthority';
import {prepareLaunchJournal,applyLaunchJournal} from './firestoreLaunchJournal';
import {isBorgesDateCorrection,isPickingProductionDateCorrection} from '../src/utils/declaredPicking0912';
import type {Receipt,Identity} from './lancamentosContingencia';
const clean=(v:any)=>JSON.parse(JSON.stringify(v));
const core=(r:any)=>JSON.stringify([r.id,r.caixa,r.pedido,r.itens,r.separador_id,r.data,!!r.pedidoPendente,r.autor,r.autor_email]);
export async function commitFirestorePicking(identity:Identity,additions:any[],replacements:Array<{original:any;next:any}>,response:any,tempos:any[]=[]):Promise<Receipt>{
 currentMigrationCertificate();const database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
 if(additions.length+replacements.length>150)throw Error('Divida a alteração de picking em lotes menores.');
 const reference=doc(database,'config','confirmacao_lancamento_'+identity.id);
 return runTransaction(database,async tx=>{
  const saved=await tx.get(reference);
  if(saved.exists()){
   if(saved.data().fingerprint!==identity.fingerprint)throw Object.assign(Error('Confirmação usada para outro conteúdo.'),{statusCode:409});
   const receipt=saved.data().migrationReceipt||saved.data(),rows=[];
   for(const previous of receipt.rows||[]){const current=await tx.get(doc(database,'lancamentos',previous.id));if(!current.exists()||core(current.data())!==core(previous))throw Object.assign(Error('Confirmação já alterada ou excluída; recarregue o histórico.'),{statusCode:409});rows.push(current.data());}
   return {...receipt,rows};
  }
  const revisionEnabled=process.env.CD_HYBRID_REVISION_WRITER_ENABLED==='true';
    // A partial marker is unsafe: no writer may advertise global coverage.
    if(revisionEnabled)assertHybridRevisionCoverage();
  const revisionRef=revisionEnabled?doc(database,'config','hybrid_firestore_revision_v1'):null;
  const revisionSnapshot=revisionRef?await tx.get(revisionRef):null;
  const rows=[...additions,...replacements.map(p=>p.next)];
  const staged=await prepareLaunchJournal(tx,database,rows);
  for(const row of additions)if(staged!.prior.has(row.id))throw Object.assign(Error('Lançamento já existe com este ID.'),{statusCode:409});
  // Picking receipts must not overwrite a timing document from another confirmation.
  // Firestore transactions require all reads to precede their writes.
  const timeIds=tempos.map(t=>t.id);
  if(timeIds.some(id=>typeof id!=='string'||!id)||new Set(timeIds).size!==timeIds.length)
    throw Object.assign(Error('IDs de tempos inválidos ou repetidos.'),{statusCode:409});
  const existingTimes=await Promise.all(timeIds.map(id=>tx.get(doc(database,'tempos_operacao',id))));
  if(existingTimes.some(s=>s.exists()))
    throw Object.assign(Error('ID de tempo já utilizado por outra confirmação.'),{statusCode:409});
  for(const {original,next} of replacements){
   const current=staged!.prior.get(original.id);
   const corrected=isPickingProductionDateCorrection(original,next.data,next.dataCaptacao)||isBorgesDateCorrection(original,next.data);
   if(!current||core(current)!==core(original)||next.id!==original.id||next.caixa!==original.caixa||next.separador_id!==original.separador_id||next.autor!==original.autor||next.autor_email!==original.autor_email||
    (next.data!==original.data&&!corrected)||(!original.pedidoPendente&&!corrected)||(original.pedido&&next.pedido!==original.pedido)||
    (next.pedidoPendente===true?next.itens!==0:!next.pedido||!Number.isSafeInteger(next.itens)||next.itens<1))throw Object.assign(Error('Original de picking alterado; recarregue antes de repetir.'),{statusCode:409});
  }
  const receipt=clean({fingerprint:identity.fingerprint,rows,response,tempos,pickingOriginals:replacements.map(p=>p.original)});
  if(Buffer.byteLength(JSON.stringify(receipt))>750000)throw Error('Comprovante de picking muito grande.');
  for(const row of rows)tx.set(doc(database,'lancamentos',row.id),clean(row));
  for(const tempo of tempos)tx.set(doc(database,'tempos_operacao',tempo.id),clean(tempo));
  tx.set(reference,receipt);
  if(revisionRef&&revisionSnapshot){
   const revisionTx={get:async (_ref:unknown)=>revisionSnapshot,
    set:(ref:unknown,value:any)=>tx.set(ref as any,value)};
   await prepareHybridRevisionBump(revisionTx,revisionRef,{writerFenced:true,mutationStaged:true});
  }
  applyLaunchJournal(tx,database,staged,rows.length+tempos.length+1);
  return receipt;
 });
}
export async function recoverFirestorePicking(replacements:Array<{original:any;next:any}>){
 currentMigrationCertificate();const database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
 const {confirmationIdentity}=await import('./lancamentoConfirmation');
 const {createHash}=await import('node:crypto');
 const transition={changes:replacements.map(({original,next})=>({id:original.id,from:[original.pedido,original.itens,original.data],to:[next.pedido,next.itens,next.data]})).sort((a,b)=>a.id.localeCompare(b.id))};
 const identity=confirmationIdentity('picking-auto-completion-v1',transition,'picking_auto_'+createHash('sha256').update(JSON.stringify(transition)).digest('hex'));
 const receipt=await getDocFromServer(doc(database,'config','confirmacao_lancamento_'+identity.id));
 if(!receipt.exists()||receipt.data().fingerprint!==identity.fingerprint)return [];
 const proof=receipt.data(),recovered=[];
 // Reconcile only the exact durable transition and its receipt, never infer a
 // completed operation from a coincidentally matching box or material count.
 for(const p of replacements){
  if(!proof.pickingOriginals?.some((old:any)=>core(old)===core(p.original))||!proof.rows?.some((next:any)=>core(next)===core(p.next)))continue;
  const row=await getDocFromServer(doc(database,'lancamentos',p.next.id));
  if(row.exists()&&core(row.data())===core(p.next))recovered.push(row.data());
 }
 return recovered;
}
