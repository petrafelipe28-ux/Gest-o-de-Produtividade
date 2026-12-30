import {createManifestAwareStorage,manifestActivationRequested} from './firestoreManifestActivation.ts';
import {createFirestoreManifestStore} from './firestoreOperationalManifest.ts';
import {createPagedBoxesStorage,pagedBoxesEmulatorRequested,pagedBoxesProductionRequested} from './firestorePagedBoxes.ts';
import {auditAdministrativeReceiptCompatibility} from './firestoreAdministrativeReceiptPreflight.ts';
/** Fresh-install operational persistence. No Redis fallback, no silent writes.
 * The revision is a compare-and-swap token: callers must retry after conflicts. */
export const OPERATIONAL_COLLECTIONS = ['separadores','lancamentos','caixas_base','reinicios_produtividade','tempos_operacao','tempos_ociosos','confirmacoes_lancamentos','estados_atividade','auditorias_retiradas','indices_deduplicacao'] as const;
export type OperationalCollection = typeof OPERATIONAL_COLLECTIONS[number];
// Until collections are sharded, reject snapshots well below Firestore's 1 MiB document limit.
export const OPERATIONAL_DOCUMENT_MAX_BYTES = 700_000;
function assertOperationalCollection(value: string): asserts value is OperationalCollection {
 if (!(OPERATIONAL_COLLECTIONS as readonly string[]).includes(value)) throw Error('FIRESTORE_OPERATIONAL_INVALID_COLLECTION');
}
function assertDocumentBudget(value: unknown): void {
 let encoded: string | undefined;
 try { encoded = JSON.stringify(value); } catch { throw Error('FIRESTORE_OPERATIONAL_INVALID_WRITE'); }
 if (typeof encoded !== 'string' || Buffer.byteLength(encoded, 'utf8') > OPERATIONAL_DOCUMENT_MAX_BYTES)
  throw Error('FIRESTORE_OPERATIONAL_DOCUMENT_TOO_LARGE');
}

export interface OperationalOutboxEvent {pedido:string; chave_evento:string; event:Record<string,unknown>}
export interface OperationalSnapshot<T=unknown> { revision:number; rows:T[] }
export interface OperationalStorage {
 read(collection:OperationalCollection):Promise<unknown>;
 compareAndSwap(collection:OperationalCollection,expectedRevision:number,next:OperationalSnapshot):Promise<boolean>;
 partitionedCollections?:ReadonlySet<OperationalCollection>;
 compareAndSwapBatch?(changes:ReadonlyArray<{collection:OperationalCollection;expectedRevision:number;next:OperationalSnapshot}>):Promise<boolean>;
 compareAndSwapBatchWithOutbox?(changes:ReadonlyArray<{collection:OperationalCollection;expectedRevision:number;next:OperationalSnapshot}>,events:readonly OperationalOutboxEvent[]):Promise<boolean>;
}
export function validateOperationalSnapshot(value:unknown,partitioned=false):OperationalSnapshot {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
 const data=value as Record<string,unknown>;
 if(!Number.isSafeInteger(data.revision)||(data.revision as number)<0||!Array.isArray(data.rows))throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
 if(data.rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
 if(!partitioned)assertDocumentBudget(data);
 return {revision:data.revision as number,rows:data.rows};
}
export function createOperationalRepository(storage:OperationalStorage){
 return {
  async load(collection:OperationalCollection):Promise<OperationalSnapshot>{
   assertOperationalCollection(collection);
   const stored=await storage.read(collection);
   return stored===null?{revision:0,rows:[]}:validateOperationalSnapshot(stored,storage.partitionedCollections?.has(collection));
  },
  async loadRequired(collection:OperationalCollection):Promise<OperationalSnapshot>{
   assertOperationalCollection(collection);
   const stored=await storage.read(collection);
   if(stored===null)throw Object.assign(Error(`FIRESTORE_OPERATIONAL_REQUIRED_MISSING:${collection}`),{code:'FIRESTORE_OPERATIONAL_REQUIRED_MISSING',statusCode:503});
   return validateOperationalSnapshot(stored,storage.partitionedCollections?.has(collection));
  },
  /** Atomic, replay-safe confirmation across the two business snapshots and a receipt ledger.
   * Caller must serialize confirmations locally and re-read after any CAS conflict. */
  async confirmBatch(input:{id:string;fingerprint:string;lancamentos:unknown[];tempos:unknown[];expectedRevisions:{lancamentos:number;tempos_operacao:number;confirmacoes_lancamentos:number};response:unknown;outboxEvents?:readonly OperationalOutboxEvent[]}):Promise<{replayed:boolean;response:unknown;revisions?:Record<string,number>}>{
   if(!/^[a-zA-Z0-9_-]{16,100}$/.test(input.id)||!/^[a-f0-9]{64}$/.test(input.fingerprint)||!Array.isArray(input.lancamentos)||!Array.isArray(input.tempos))throw Error('FIRESTORE_OPERATIONAL_INVALID_CONFIRMATION');
   const receipts=await this.load('confirmacoes_lancamentos');
   if(!auditAdministrativeReceiptCompatibility(receipts.rows).compatible)
    throw Error('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
   // A damaged or duplicated receipt ledger must never authorize a replay.
   const receiptIds=new Set<string>();
   for(const row of receipts.rows as Record<string,unknown>[]){
    if(typeof row.id!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(row.id)||
       typeof row.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(row.fingerprint)||
       !Object.hasOwn(row,'response')||receiptIds.has(row.id))
     throw Error('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
    receiptIds.add(row.id);
   }
   const prior=receipts.rows.find((row:any)=>row.id===input.id) as any;
   if(prior){
    if(prior.fingerprint!==input.fingerprint)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFIRMATION_ID_REUSED'),{statusCode:409});
    return {replayed:true,response:prior.response};
   }
   if(receipts.revision!==input.expectedRevisions.confirmacoes_lancamentos)throw Error('FIRESTORE_OPERATIONAL_CONFLICT');
   // Preserve only confirmed rows, never the entire operational snapshot.
   // A receipt without exact provenance cannot authorize later administrative removal.
   const response=input.response as {lancamentos?:unknown[]}|null;
   if(!response||!Array.isArray(response.lancamentos)||
      response.lancamentos.some(row=>!row||typeof row!=='object'||typeof (row as {id?:unknown}).id!=='string')||
      new Set(response.lancamentos.map(row=>(row as {id:string}).id)).size!==response.lancamentos.length||
      response.lancamentos.some(row=>!input.lancamentos.some(current=>
       JSON.stringify(current)===JSON.stringify(row))))
    throw Error('FIRESTORE_OPERATIONAL_CONFIRMATION_PROVENANCE_REQUIRED');
   const cleanReceipt=JSON.parse(JSON.stringify({id:input.id,fingerprint:input.fingerprint,
    response:input.response,rows:response.lancamentos}));
   if(!storage.partitionedCollections?.has('confirmacoes_lancamentos'))
    assertDocumentBudget({revision:receipts.revision+1,rows:[...receipts.rows,cleanReceipt]});
   try {
    const next=await this.replaceBatch([
     {collection:'lancamentos',expectedRevision:input.expectedRevisions.lancamentos,rows:input.lancamentos},
     {collection:'tempos_operacao',expectedRevision:input.expectedRevisions.tempos_operacao,rows:input.tempos},
     {collection:'confirmacoes_lancamentos',expectedRevision:receipts.revision,rows:[...receipts.rows,cleanReceipt]}
    ],input.outboxEvents||[]);
    return {replayed:false,response:input.response,revisions:Object.fromEntries(Object.entries(next).map(([key,value])=>[key,(value as OperationalSnapshot).revision]))};
   } catch(error) {
    // Another server may have committed this exact confirmation after our first
    // receipt read. Re-read authoritative storage; never retry stale snapshots.
    if((error as {code?:string})?.code!=='FIRESTORE_OPERATIONAL_CONFLICT')throw error;
    const current=await this.load('confirmacoes_lancamentos');
    if(!auditAdministrativeReceiptCompatibility(current.rows).compatible)
     throw Error('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
    const seen=new Set<string>();
    for(const row of current.rows as Record<string,unknown>[]){
     if(typeof row.id!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(row.id)||
        typeof row.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(row.fingerprint)||
        !Object.hasOwn(row,'response')||seen.has(row.id))throw Error('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
     seen.add(row.id);
    }
    const winner=current.rows.find((row:any)=>row.id===input.id) as any;
    if(!winner)throw error;
    if(winner.fingerprint!==input.fingerprint)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFIRMATION_ID_REUSED'),{statusCode:409});
    return {replayed:true,response:winner.response};
   }
  },
  /** Atomic reset primitive: remove matching operation times and append its audit record.
   * Does not update activity states; callers must not expose a complete reset until
   * those state transitions are included in the same durable workflow. */
  async prepareResetAndCommit(input:{
   expectedRevisions:{tempos_operacao:number;reinicios_produtividade:number;estados_atividade:number;separadores:number};
   times:unknown[];resets:unknown[];states:unknown[];separadores:unknown[];resetRecord:Record<string,unknown>;
   removedTimeIds:string[];affectedOperatorIds:string[];updatedAt:string;
  }):Promise<{tempos_operacao:OperationalSnapshot;reinicios_produtividade:OperationalSnapshot;estados_atividade:OperationalSnapshot;separadores:OperationalSnapshot}>{
   if(!input||!Array.isArray(input.times)||!Array.isArray(input.resets)||!Array.isArray(input.states)||!Array.isArray(input.separadores)||!Array.isArray(input.removedTimeIds)||!Array.isArray(input.affectedOperatorIds)||typeof input.updatedAt!=='string'||!Number.isFinite(Date.parse(input.updatedAt))||
      !input.resetRecord||typeof input.resetRecord!=='object'||Array.isArray(input.resetRecord)||
      typeof input.resetRecord.id!=='string'||!input.resetRecord.id||
      input.resets.some((r:any)=>r.id===input.resetRecord.id))throw Error('FIRESTORE_OPERATIONAL_INVALID_RESET');
   const affected=new Set(input.affectedOperatorIds);
   if(affected.size!==input.affectedOperatorIds.length||input.affectedOperatorIds.some(id=>typeof id!=='string'||!id)||
      input.states.some((row:any)=>!row||typeof row!=='object'||typeof row.operadorId!=='string')||
      new Set(input.states.map((row:any)=>row.operadorId)).size!==input.states.length||
      affected.size===0)throw Error('FIRESTORE_OPERATIONAL_INVALID_RESET');
   // Never accept caller-provided partial snapshots as the basis for a destructive reset.
   const [persistedTimes,persistedResets,persistedStates,persistedSeparadores]=await Promise.all([
    this.load('tempos_operacao'),this.load('reinicios_produtividade'),this.load('estados_atividade'),this.load('separadores')
   ]);
   if(persistedTimes.revision!==input.expectedRevisions.tempos_operacao||
      persistedResets.revision!==input.expectedRevisions.reinicios_produtividade||
      persistedStates.revision!==input.expectedRevisions.estados_atividade||
      persistedSeparadores.revision!==input.expectedRevisions.separadores)
    throw Error('FIRESTORE_OPERATIONAL_CONFLICT');
   if(JSON.stringify(persistedTimes.rows)!==JSON.stringify(input.times)||
      JSON.stringify(persistedResets.rows)!==JSON.stringify(input.resets)||
      JSON.stringify(persistedStates.rows)!==JSON.stringify(input.states)||
      JSON.stringify(persistedSeparadores.rows)!==JSON.stringify(input.separadores))
    throw Error('FIRESTORE_OPERATIONAL_RESET_SNAPSHOT_MISMATCH');
   if(!input.affectedOperatorIds.every(id=>input.states.some((row:any)=>row.operadorId===id)))
    throw Error('FIRESTORE_OPERATIONAL_INVALID_RESET');
   const roster=input.separadores as Array<{id?:unknown;nome?:unknown;ativo?:unknown}>;
   if(roster.some(row=>!row||typeof row.id!=='string'||typeof row.nome!=='string')||
      new Set(roster.map(row=>row.id)).size!==roster.length)throw Error('FIRESTORE_OPERATIONAL_INVALID_RESET');
   const record=input.resetRecord as {tipoEscopo?:unknown;colaboradorId?:unknown;colaboradoresAfetados?:unknown};
   const expectedScope=record.tipoEscopo==='todos'
    ?roster.filter(row=>row.ativo===true).map(row=>({id:row.id,nome:row.nome}))
    :roster.filter(row=>row.id===record.colaboradorId).map(row=>({id:row.id,nome:row.nome}));
   if((record.tipoEscopo!=='todos'&&record.tipoEscopo!=='individual')||
      expectedScope.length===0||
      JSON.stringify(expectedScope)!==JSON.stringify(record.colaboradoresAfetados)||
      JSON.stringify(expectedScope.map(row=>row.id))!==JSON.stringify(input.affectedOperatorIds))
    throw Error('FIRESTORE_OPERATIONAL_RESET_SCOPE_MISMATCH');
   const nextStates=input.states.map((row:any)=>affected.has(row.operadorId)?{
    ...row,status:'ativo',encerradoEm:null,encerradoPor:null,
    ociosidadeAdicionalConsolidadaMinutos:0,updatedAt:input.updatedAt
   }:row);
   const ids=new Set(input.removedTimeIds);
   if(ids.size!==input.removedTimeIds.length||input.removedTimeIds.some(id=>typeof id!=='string'||!id)||
      input.times.some((r:any)=>!r||typeof r!=='object'||typeof r.id!=='string'))throw Error('FIRESTORE_OPERATIONAL_INVALID_RESET');
   const existing=new Set(input.times.map((r:any)=>r.id));
   if([...ids].some(id=>!existing.has(id)))throw Error('FIRESTORE_OPERATIONAL_INVALID_RESET');
   const remaining=input.times.filter((r:any)=>!ids.has(r.id));
   const committed=await this.replaceBatch([
    {collection:'tempos_operacao',expectedRevision:input.expectedRevisions.tempos_operacao,rows:remaining},
    {collection:'reinicios_produtividade',expectedRevision:input.expectedRevisions.reinicios_produtividade,rows:[input.resetRecord,...input.resets]},
    {collection:'estados_atividade',expectedRevision:input.expectedRevisions.estados_atividade,rows:nextStates},
    {collection:'separadores',expectedRevision:input.expectedRevisions.separadores,rows:input.separadores}
   ]);
   return {tempos_operacao:committed.tempos_operacao,reinicios_produtividade:committed.reinicios_produtividade,estados_atividade:committed.estados_atividade,separadores:committed.separadores};
  },
  async replaceBatch(changes:ReadonlyArray<{collection:OperationalCollection;expectedRevision:number;rows:unknown[]}>,outboxEvents:readonly OperationalOutboxEvent[]=[]):Promise<Record<string,OperationalSnapshot>>{
   if(!Array.isArray(changes)||changes.length<2||changes.length>OPERATIONAL_COLLECTIONS.length||!storage.compareAndSwapBatch)throw Error('FIRESTORE_OPERATIONAL_BATCH_UNAVAILABLE');
   const seen=new Set<string>();
   const prepared=changes.map(({collection,expectedRevision,rows})=>{
    assertOperationalCollection(collection);
    if(seen.has(collection)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision===Number.MAX_SAFE_INTEGER||!Array.isArray(rows))throw Error('FIRESTORE_OPERATIONAL_INVALID_WRITE');
    seen.add(collection);
    return {collection,expectedRevision,next:validateOperationalSnapshot({revision:expectedRevision+1,rows},storage.partitionedCollections?.has(collection))};
   });
   if(!Array.isArray(outboxEvents)||outboxEvents.length>350)throw Error('FIRESTORE_OUTBOX_BATCH_LIMIT');
   if(outboxEvents.length&&!storage.compareAndSwapBatchWithOutbox)throw Error('FIRESTORE_OUTBOX_ATOMIC_BATCH_UNAVAILABLE');
   const committed=outboxEvents.length
    ?await storage.compareAndSwapBatchWithOutbox!(prepared,outboxEvents)
    :await storage.compareAndSwapBatch(prepared);
   if(!committed)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   return Object.fromEntries(prepared.map(change=>[change.collection,change.next]));
  },
  async replace(collection:OperationalCollection,expectedRevision:number,rows:unknown[]):Promise<OperationalSnapshot>{
   assertOperationalCollection(collection);
   if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision===Number.MAX_SAFE_INTEGER||!Array.isArray(rows))throw Error('FIRESTORE_OPERATIONAL_INVALID_WRITE');
   const next=validateOperationalSnapshot({revision:expectedRevision+1,rows},storage.partitionedCollections?.has(collection));
   if(!storage.partitionedCollections?.has(collection))assertDocumentBudget(next);
   const written=await storage.compareAndSwap(collection,expectedRevision,next);
   if(!written)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   return next;
  }
 };
}
/** Firestore adapter: one transaction per collection, no partial multi-document snapshots. */
export function createFirestoreOperationalStorage(db:any):OperationalStorage{
 const legacy:OperationalStorage = {
  async read(collection){
   const {doc,getDocFromServer}=await import('./firestoreBudget.ts');
   const snap=await getDocFromServer(doc(db,'_operational_v1',collection));
   return snap.exists()?snap.data():null;
  },
  async compareAndSwapBatch(changes){
   const {doc,runTransaction}=await import('./firestoreBudget.ts');
   return runTransaction(db,async tx=>{
    // All transaction reads must precede all writes.
    const refs=changes.map(change=>doc(db,'_operational_v1',change.collection));
    const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)));
    for(let i=0;i<changes.length;i++){
     const previous=snapshots[i].exists()?validateOperationalSnapshot(snapshots[i].data()):{revision:0,rows:[]};
     if(previous.revision!==changes[i].expectedRevision)return false;
    }
    for(let i=0;i<changes.length;i++)tx.set(refs[i],changes[i].next);
    return true;
   });
  },
  /** Firestore-only: operational confirmation and SharePoint outbox are
   * committed atomically. Previously migrated held events are never replaced. */
  async compareAndSwapBatchWithOutbox(changes,events){
   if(!Array.isArray(events)||events.length<1||events.length>350)throw Error('FIRESTORE_OUTBOX_BATCH_LIMIT');
   const pedidos=new Set<string>();
   for(const row of events){
    if(!row||typeof row.pedido!=='string'||!row.pedido||row.pedido.length>150||
       row.pedido.includes('/')||row.pedido==='.'||row.pedido==='..'||
       !/^[a-f0-9]{64}$/.test(row.chave_evento)||
       !row.event||typeof row.event!=='object'||Array.isArray(row.event)||
       row.event.pedido!==row.pedido||row.event.chave_evento!==row.chave_evento||
       !((row.event.operacao==='UPSERT'&&row.event.tipo_evento==='LANCAMENTO_EXPEDICAO')||(row.event.operacao==='DELETE'&&row.event.tipo_evento==='LANCAMENTO_EXCLUIDO'))||
       typeof row.event.itens!=='number'||!Number.isSafeInteger(row.event.itens)||row.event.itens<1||
       pedidos.has(row.pedido))throw Error('FIRESTORE_OUTBOX_EVENT_INVALID');
    pedidos.add(row.pedido);
   }
   const {doc,runTransaction}=await import('./firestoreBudget.ts');
   return runTransaction(db,async tx=>{
    const refs=changes.map(change=>doc(db,'_operational_v1',change.collection));
    // DELETE has its own permanent hold so a historical UPSERT is never overwritten.
    const pendingRefs=events.map(row=>doc(db,row.event.operacao==='DELETE'?'_sharepoint_delete_outbox':'_sharepoint_outbox',row.pedido));
    const ackRefs=events.map(row=>doc(db,row.event.operacao==='DELETE'?'_sharepoint_delete_ack':'_sharepoint_ack',row.pedido));
    // Every read is completed before the first write, including historical holds.
    const snapshots=await Promise.all([...refs,...pendingRefs,...ackRefs].map(ref=>tx.get(ref)));
    const operational=snapshots.slice(0,refs.length);
    const pending=snapshots.slice(refs.length,refs.length+events.length);
    const ack=snapshots.slice(refs.length+events.length);
    for(let i=0;i<changes.length;i++){
     const previous=operational[i].exists()?validateOperationalSnapshot(operational[i].data()):{revision:0,rows:[]};
     if(previous.revision!==changes[i].expectedRevision)return false;
    }
    const stable=(value:unknown):string=>JSON.stringify(value,(_key,entry)=>
      entry&&typeof entry==='object'&&!Array.isArray(entry)
       ?Object.fromEntries(Object.keys(entry).sort().map(key=>[key,entry[key]])):entry);
    for(let i=0;i<events.length;i++){
     const key=events[i].chave_evento;
     if((pending[i].exists()&&pending[i].data()?.chave_evento!==key)||
        (ack[i].exists()&&ack[i].data()?.chave_evento!==key)||
        (pending[i].exists()&&stable(pending[i].data()?.event)!==stable(events[i].event)))
      throw Object.assign(Error('FIRESTORE_OUTBOX_EVENT_CONFLICT'),{code:'FIRESTORE_OUTBOX_EVENT_CONFLICT',statusCode:409});
    }
    for(let i=0;i<changes.length;i++)tx.set(refs[i],changes[i].next);
    for(let i=0;i<events.length;i++){
     if(pending[i].exists()||ack[i].exists())continue;
     const row=events[i];
     tx.set(pendingRefs[i],{pedido:row.pedido,chave_evento:row.chave_evento,event:row.event,
      status:'permanent',lastError:'migration_reconciliation_required',attempts:0,
      leaseOwner:null,leaseExpiresAt:0,retryAt:0,createdAt:new Date().toISOString()});
    }
    return true;
   });
  },
  async compareAndSwap(collection,expectedRevision,next){
   const {doc,runTransaction}=await import('./firestoreBudget.ts');
   return runTransaction(db,async tx=>{
    const ref=doc(db,'_operational_v1',collection),snap=await tx.get(ref);
    const previous=snap.exists()?validateOperationalSnapshot(snap.data()):{revision:0,rows:[]};
    if(previous.revision!==expectedRevision)return false;
    tx.set(ref,next);
    return true;
   });
  }
 };
 // Box manifest is selected only for the isolated emulator or explicitly authorized cloud target.
 // Startup and incomplete mutation workflows remain separately fenced.
 
 const pagesRequested=pagedBoxesEmulatorRequested()||pagedBoxesProductionRequested();
 const existingRequested=manifestActivationRequested();
 let adapter=existingRequested
  ?createManifestAwareStorage(legacy,createFirestoreManifestStore(db),true,process.env.FIRESTORE_MANIFEST_V2_CONFIRMATIONS==='true',process.env.FIRESTORE_MANIFEST_V2_RESETS==='true')
  :legacy;
 if(pagesRequested)adapter=createPagedBoxesStorage(adapter,createFirestoreManifestStore(db));
 return adapter;
}
