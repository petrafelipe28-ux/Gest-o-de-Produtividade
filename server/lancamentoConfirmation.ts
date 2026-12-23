import {isBorgesDateCorrection,isPickingProductionDateCorrection} from '../src/utils/declaredPicking0912';
import {recordDbUsage} from './dbUsage';
import {firebasePrimaryTarget} from './migrationAuthority';
import {prepareLaunchJournal,applyLaunchJournal} from './firestoreLaunchJournal';
import { createHash, randomUUID } from 'node:crypto';
import { doc, getDocFromServer, runTransaction } from './firestoreBudget';
import { getFirestoreDb } from './firebase';
import {prepareHybridRevisionBump} from './hybridTransactionalRevision';
import {assertHybridRevisionCoverage} from './hybridRevisionCoverage';
import type { Lancamento, TempoOperacao } from '../src/types';
import type { Receipt } from './lancamentosContingencia';

export function confirmationIdentity(kind: string, input: unknown, suppliedId?: string) {
  const id = suppliedId ?? randomUUID();
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(id)) {
    throw Object.assign(new Error('Identificador de confirmação inválido.'), { statusCode: 400 });
  }
  return { id, fingerprint: createHash('sha256').update(JSON.stringify({ kind, input })).digest('hex') };
}

function requireDb() {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase indisponível. A confirmação não foi salva; tente novamente.');
  return db;
}

function readReceipt(snapshot: any, fingerprint: string) {
  if (!snapshot.exists()) return null;
  const receipt = snapshot.data();
  if (receipt.fingerprint !== fingerprint) {
    throw Object.assign(new Error('Esta confirmação já foi usada para outro conteúdo.'), { statusCode: 409 });
  }
  return receipt;
}

export async function getLancamentoConfirmation(identity: { id: string; fingerprint: string }) {
  const snapshot = await getDocFromServer(doc(requireDb(), 'config', `confirmacao_lancamento_${identity.id}`));
  const receipt = readReceipt(snapshot, identity.fingerprint);
  if (!receipt) return null;
  // A retry must not resurrect launches or intervals explicitly deleted later.
  const rows: Lancamento[] = receipt.rows || receipt.response.lancamentos || [receipt.response.lancamento].filter(Boolean);
  const existingRows: Lancamento[] = [];
  for (const row of rows) {
    const current = await getDocFromServer(doc(requireDb(), 'lancamentos', row.id));
    if (!current.exists()) throw Object.assign(new Error('Esta confirmação já foi processada, mas um lançamento foi removido depois. Atualize a tela.'), { statusCode: 409 });
    existingRows.push(current.data() as Lancamento);
  }
  receipt.rows=existingRows;
  if (receipt.response.lancamentos) receipt.response.lancamentos = receipt.response.lancamentos.map((old:any)=>existingRows.find(row=>row.id===old.id)||old);
  else if(receipt.response.lancamento&&existingRows[0])receipt.response.lancamento=existingRows[0];
  if(receipt.response.atualizados)receipt.response.atualizados=receipt.response.atualizados.map((old:any)=>existingRows.find(row=>row.id===old.id)||old);
  const tempos: TempoOperacao[] = [];
  for (const tempo of receipt.tempos || []) {
    const current = await getDocFromServer(doc(requireDb(), 'tempos_operacao', tempo.id));
    if (current.exists()) tempos.push(current.data() as TempoOperacao);
  }
  return { ...receipt, tempos };
}

// A receipt and all business records commit together. A lost HTTP response can
// be retried using the same ID, even after a server restart, without another write.
export async function commitLancamentoConfirmation<T>(
  identity: { id: string; fingerprint: string },
  lancamentos: Lancamento[],
  response: T,
  buildTempos: (previous: Map<string, TempoOperacao>) => Promise<TempoOperacao[]>
): Promise<{ response: T; tempos: TempoOperacao[]; replayed: boolean }> {
  const db = requireDb();
  const operadores = [...new Set(lancamentos.map(l => l.separador_id))];
  // One receipt, each launch, one interval and one cursor per operator.
  if (lancamentos.length + operadores.length * 2 + 1 > 500) {
    throw Object.assign(new Error('Lote muito grande para confirmação única. Divida em lotes menores.'), { statusCode: 400 });
  }
  const receiptRef = doc(db, 'config', `confirmacao_lancamento_${identity.id}`);
  const result=await runTransaction(db, async transaction => {
    const existing = readReceipt(await transaction.get(receiptRef), identity.fingerprint);
    if (existing) return { response: existing.response, tempos: existing.tempos, replayed: true };
    // Opt-in revision protocol: never enable on an uninitialized Firestore marker.
    // The marker read must happen BEFORE the first transaction write.
    const revisionEnabled=process.env.CD_HYBRID_REVISION_WRITER_ENABLED==='true';
    // A partial marker is unsafe: no writer may advertise global coverage.
    if(revisionEnabled)assertHybridRevisionCoverage();
    const revisionRef=revisionEnabled?doc(db,'config','hybrid_firestore_revision_v1'):null;
    const revisionSnapshot=revisionRef?await transaction.get(revisionRef):null;
    const previous = new Map<string, TempoOperacao>();
    const cursors = operadores.map(id => doc(db, 'config', `ultimo_lote_${createHash('sha256').update(id).digest('hex')}`));
    for (let i = 0; i < operadores.length; i++) {
      const snapshot = await transaction.get(cursors[i]);
      if (snapshot.exists()) previous.set(operadores[i], snapshot.data().tempo);
    }
    const tempos = await buildTempos(previous);
    const journal=await prepareLaunchJournal(transaction,db,lancamentos);
    if(journal&&lancamentos.some(row=>journal.prior.has(row.id)))throw Object.assign(Error('ID de lançamento já existente.'),{statusCode:409});
    // Preserve receipt idempotency, but never overwrite an unrelated launch or interval.
    const launchIds=lancamentos.map(row=>row.id),tempoIds=tempos.map(tempo=>tempo.id);
    if(new Set(launchIds).size!==launchIds.length||new Set(tempoIds).size!==tempoIds.length)
      throw Object.assign(Error('IDs repetidos na confirmação.'),{statusCode:409});
    const [existingLaunches,existingTempos]=await Promise.all([
      Promise.all(launchIds.map(id=>transaction.get(doc(db,'lancamentos',id)))),
      Promise.all(tempoIds.map(id=>transaction.get(doc(db,'tempos_operacao',id))))
    ]);
    if(existingLaunches.some(snapshot=>snapshot.exists())||existingTempos.some(snapshot=>snapshot.exists()))
      throw Object.assign(Error('ID de lançamento ou tempo já existente.'),{statusCode:409});
    const receipt = JSON.parse(JSON.stringify({ fingerprint: identity.fingerprint, response, tempos }));
    if (Buffer.byteLength(JSON.stringify(receipt)) > 750_000) {
      throw Object.assign(new Error('Conteúdo do lote muito grande. Divida em lotes menores.'), { statusCode: 400 });
    }
    for (const item of lancamentos) {
      transaction.set(doc(db, 'lancamentos', item.id), JSON.parse(JSON.stringify(item)));
    }
    for (const tempo of tempos) {
      transaction.set(doc(db, 'tempos_operacao', tempo.id), JSON.parse(JSON.stringify(tempo)));
      const index = operadores.indexOf(tempo.operadorId);
      transaction.set(cursors[index], { tempo });
    }
    transaction.set(receiptRef, receipt);
    if(revisionRef&&revisionSnapshot){
      // Use the already-read snapshot: Firestore rejects reads after writes.
      const revisionTx={get:async (_ref:unknown)=>revisionSnapshot,
        set:(ref:unknown,value:any)=>transaction.set(ref as any,value)};
      await prepareHybridRevisionBump(revisionTx,revisionRef,{writerFenced:true,mutationStaged:true});
    }
    applyLaunchJournal(transaction,db,journal,lancamentos.length+tempos.length*2+1);
    return { response, tempos, replayed: false };
  });
  recordDbUsage('Firebase / confirmação de pedidos',{writes:result.replayed?0:lancamentos.length+result.tempos.length*2+1,skipped:result.replayed?1:0});
  return result;
}


// Mirror the durable journal with original document IDs and timestamps. A canonical
// receipt commits atomically with the rows; replays never rewrite confirmed records.
export async function espelharContingenciaFirebase(id:string, receipt:Receipt) {
  if(firebasePrimaryTarget())throw Error('Espelhamento do diário histórico desativado no novo banco principal.');
  if(!/^[a-zA-Z0-9_-]{16,100}$/.test(id)) throw new Error('Identificador de diário inválido.');
  const db=requireDb();
  // Provisional scans are backed up in the canonical config receipt only.
  // Existing Firestore launch validation requires a positive material quantity.
  const provisional=receipt.rows.filter(row=>row.pedidoPendente===true);
  if(provisional.length&&(provisional.some(row=>(row.pedido!==''&&!/^\d{9}$/.test(row.pedido))||row.itens!==0)||receipt.tempos.length)) throw new Error('Lote provisório inconsistente.');
  const rows=receipt.rows.filter(row=>!row.pedidoPendente);
  const tempos=receipt.tempos;
  const digest=createHash('sha256').update(JSON.stringify([receipt.fingerprint,receipt.rows,tempos,receipt.response])).digest('hex');
  const ref=doc(db,'config','confirmacao_lancamento_'+id);
  const ops=[...new Set(tempos.map(t=>t.operadorId))];
  if(rows.length+tempos.length+ops.length+1>500) throw new Error('Lote excede limite de gravação do Firebase.');
  const result=await runTransaction(db,async transaction=>{
    const previous=await transaction.get(ref);
    if(previous.exists()){
      const data=previous.data();
      if(data.fingerprint!==receipt.fingerprint) throw new Error('Comprovante Firebase divergente: '+id);
      if(data.contingenciaMirrorDigest===digest) return {gravados:0,confirmados:receipt.rows.length,replayed:true,provisorios:provisional.length,documentWrites:0};
      // Complete existing provisional receipts without rewriting confirmed rows.
      const history=receipt.pickingCompletions||[];
      const historyStart=history.findIndex(step=>step.previousDigest===data.contingenciaMirrorDigest);
      const originals=new Map<string,Lancamento>();
      if(historyStart>=0)for(const step of history.slice(historyStart))for(const row of step.originals)if(!originals.has(row.id))originals.set(row.id,row);
      const completion=historyStart>=0?{previousDigest:data.contingenciaMirrorDigest,originals:[...originals.values()]}:receipt.provisionalCompletion;
      if(completion && (data.contingenciaMirrorDigest===completion.previousDigest ||
         (id==='admin_20261204_lucas_provisorios_21_v1'&&receipt.provisionalRemoval&&data.contingenciaMirrorDigest===receipt.provisionalRemoval.previousDigest)) &&
         !tempos.length && completion.originals.length){
        const previousRows:Lancamento[]=data.response?.lancamentos;
        if(!Array.isArray(previousRows))throw new Error('Comprovante anterior inválido.');
        const patches=completion.originals.map(old=>{
          const prior=previousRows.find(r=>r.id===old.id),next=receipt.rows.find(r=>r.id===old.id);
          const productionCorrection=!!next&&historyStart>=0&&isPickingProductionDateCorrection(old,next.data,next.dataCaptacao)&&next.pickingSemHorario===true&&id.startsWith('picking_');
          const correctedDate=productionCorrection||!!next&&historyStart>=0&&isBorgesDateCorrection(old,next.data)&&next.pickingSemHorario===true;
          const stillPending=historyStart>=0&&next?.pedido===''&&next.pedidoPendente===true&&next.itens===0&&old.pedido===''&&(correctedDate||next.data===old.data);
          if(!prior||!next||(!productionCorrection&&(!old.pedidoPendente||old.itens!==0))||prior.caixa!==old.caixa||prior.pedido!==old.pedido||prior.separador_id!==old.separador_id||prior.itens!==old.itens||(!old.pedidoPendente&&(next.pedido!==old.pedido||next.itens!==old.itens||next.pedidoPendente))||
             next.caixa!==old.caixa||next.separador_id!==old.separador_id||(!correctedDate&&next.data!==old.data)||(correctedDate&&prior.data!==old.data)||(old.pedido&&next.pedido!==old.pedido)||(!stillPending&&!/^\d{9}$/.test(next.pedido)))throw new Error('Complemento Firebase divergente.');
          return {next,original:old,productionCorrection,ref:doc(db,'lancamentos',next.id)};
        });
        const promoted=patches.filter(p=>!p.next.pedidoPendente);
        const snapshots=await Promise.all(promoted.map(p=>transaction.get(p.ref)));
        let gravados=0;
        for(let i=0;i<promoted.length;i++){
          const p=promoted[i],old=snapshots[i],v=old.data();
          const sameCore=(row:Lancamento)=>v&&v.caixa===row.caixa&&v.pedido===row.pedido&&v.itens===row.itens&&v.separador_id===row.separador_id&&v.data===row.data;
          if(p.productionCorrection&&!p.original.pedidoPendente){if(!old.exists()||(!sameCore(p.original)&&!sameCore(p.next)))throw new Error('Documento original Firebase divergente.');}
          else if(old.exists()&&!sameCore(p.next))throw new Error('Documento já existente divergente.');
        }
        promoted.forEach((p,i)=>{if(!snapshots[i].exists()||(p.productionCorrection&&!p.original.pedidoPendente&&snapshots[i].data()?.data!==p.next.data)){transaction.set(p.ref,JSON.parse(JSON.stringify(p.next)));gravados++;}});
        transaction.set(ref,JSON.parse(JSON.stringify({fingerprint:receipt.fingerprint,response:receipt.response,tempos,contingenciaMirrorDigest:digest})));
        return {gravados,confirmados:receipt.rows.length,replayed:false,provisorios:provisional.length,documentWrites:gravados+1};
      }
      // A provisional-only receipt has no canonical launch documents.
      // Amend only its confirmation after matching the original digest.
      if(id==='admin_20261204_lucas_provisorios_21_v1' && receipt.provisionalRemoval &&
         data.contingenciaMirrorDigest===receipt.provisionalRemoval.previousDigest &&
         rows.length===0 && tempos.length===0 && provisional.length===10 &&
         receipt.removedRows?.length===11 &&
         receipt.removedRows.every(row=>row.pedidoPendente===true && row.pedido==='' && row.itens===0)){
        transaction.set(ref,JSON.parse(JSON.stringify({fingerprint:receipt.fingerprint,response:receipt.response,tempos,contingenciaMirrorDigest:digest})));
        return {gravados:0,confirmados:receipt.rows.length,replayed:false,provisorios:provisional.length,documentWrites:1};
      }
      const correction=receipt.firebaseCorrection;
      if(!correction || data.contingenciaMirrorDigest!==correction.previousDigest || correction.originals.length<1 || correction.originals.length>3) throw new Error('Comprovante Firebase divergente: '+id);
      const patches=correction.originals.map(original=>{
        const next=rows.find(row=>row.id===original.id);
        if(!next||next.caixa!==original.caixa||next.pedido!==original.pedido||next.itens!==original.itens) throw new Error('Correção Firebase inválida.');
        return {original,next,ref:doc(db,'lancamentos',original.id)};
      });
      const snapshots=await Promise.all(patches.map(p=>transaction.get(p.ref)));
      for(let i=0;i<patches.length;i++){
        const old=snapshots[i], p=patches[i], v=old.data();
        if(!old.exists()||!v||v.caixa!==p.original.caixa||v.pedido!==p.original.pedido||v.separador_id!==p.original.separador_id||v.data!==p.original.data||v.itens!==p.original.itens) throw new Error('Registro original Firebase divergente: '+p.original.caixa);
      }
      for(const p of patches) transaction.set(p.ref,JSON.parse(JSON.stringify(p.next)));
      transaction.set(ref,JSON.parse(JSON.stringify({fingerprint:receipt.fingerprint,response:receipt.response,tempos,contingenciaMirrorDigest:digest})));
      return {gravados:0,confirmados:rows.length,replayed:false,corrigidos:patches.length,documentWrites:patches.length+1};
    }
    const rowRefs=rows.map(row=>doc(db,'lancamentos',row.id));
    const tempoRefs=tempos.map(t=>doc(db,'tempos_operacao',t.id));
    const cursors=ops.map(op=>doc(db,'config','ultimo_lote_'+createHash('sha256').update(op).digest('hex')));
    const [existingRows,existingTempos,previousCursors]=await Promise.all([
      Promise.all(rowRefs.map(r=>transaction.get(r))),
      Promise.all(tempoRefs.map(r=>transaction.get(r))),
      Promise.all(cursors.map(r=>transaction.get(r)))
    ]);
    for(let i=0;i<rows.length;i++){
      const old=existingRows[i];
      if(old.exists()){
        const v=old.data(), row=rows[i];
        if(v.caixa!==row.caixa||v.pedido!==row.pedido||v.separador_id!==row.separador_id||v.itens!==row.itens||v.data!==row.data) throw new Error('Lançamento Firebase divergente: '+row.caixa);
      }
    }
    for(let i=0;i<tempos.length;i++){
      const old=existingTempos[i];
      if(old.exists()&&(old.data().operadorId!==tempos[i].operadorId||old.data().timestampConfirmacao!==tempos[i].timestampConfirmacao)) throw new Error('Tempo Firebase divergente.');
    }
    const canonical=JSON.parse(JSON.stringify({fingerprint:receipt.fingerprint,response:receipt.response,tempos,contingenciaMirrorDigest:digest}));
    if(Buffer.byteLength(JSON.stringify(canonical))>750000) throw new Error('Comprovante muito grande.');
    let gravados=0,documentWrites=1;
    rows.forEach((row,i)=>{if(!existingRows[i].exists()){transaction.set(rowRefs[i],JSON.parse(JSON.stringify(row)));gravados++;documentWrites++;}});
    tempos.forEach((tempo,i)=>{if(!existingTempos[i].exists()){transaction.set(tempoRefs[i],JSON.parse(JSON.stringify(tempo)));documentWrites++;}});
    ops.forEach((op,i)=>{
      const latest=tempos.filter(t=>t.operadorId===op).sort((a,b)=>Date.parse(b.timestampConfirmacao)-Date.parse(a.timestampConfirmacao))[0];
      const old=previousCursors[i].exists()?previousCursors[i].data()?.tempo:null;
      if(latest&&(!old||Date.parse(latest.timestampConfirmacao)>Date.parse(old.timestampConfirmacao))){transaction.set(cursors[i],JSON.parse(JSON.stringify({tempo:latest})));documentWrites++;}
    });
    transaction.set(ref,canonical);
    return {gravados,confirmados:receipt.rows.length,replayed:false,provisorios:provisional.length,documentWrites};
  });
  recordDbUsage('Firebase / espelhamento de pedidos',{writes:result.documentWrites,skipped:result.replayed?1:0});
  return result;
}

