import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository, type OperationalCollection, type OperationalSnapshot} from '../server/firestoreOperationalRepository.ts';
import {assertFirestoreOnlyStartupSafe} from '../server/firestoreStartupPolicy.ts';

function fakeStorage(){
 const data=new Map<OperationalCollection,OperationalSnapshot>();
 const read=async (collection:OperationalCollection)=>structuredClone(data.get(collection)??null);
 const compareAndSwap=async(collection:OperationalCollection,expectedRevision:number,next:OperationalSnapshot)=>{
  if((data.get(collection)?.revision??0)!==expectedRevision)return false;
  data.set(collection,structuredClone(next));return true;
 };
 const compareAndSwapBatch=async(changes:ReadonlyArray<{collection:OperationalCollection;expectedRevision:number;next:OperationalSnapshot}>)=>{
  if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
  for(const c of changes)data.set(c.collection,structuredClone(c.next));
  return true;
 };
 return {data,read,compareAndSwap,compareAndSwapBatch};
}

test('Firestore-only requires an authorized Firestore target and rejects Redis primary',()=>{
 assert.throws(()=>assertFirestoreOnlyStartupSafe({FIRESTORE_ONLY:'true'}),/FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED/);
 assert.throws(()=>assertFirestoreOnlyStartupSafe({FIRESTORE_ONLY:'true',REDIS_PRIMARY_TEMPORARY:'true'}),/FIRESTORE_ONLY_REDIS_PRIMARY_CONFLICT/);
});

test('operational revisions reject stale writes without changing persisted rows',async()=>{
 const storage=fakeStorage(),repo=createOperationalRepository(storage);
 assert.deepEqual(await repo.load('lancamentos'),{revision:0,rows:[]});
 await repo.replace('lancamentos',0,[{id:'a',quantidade:1}]);
 await assert.rejects(repo.replace('lancamentos',0,[{id:'b'}]),/FIRESTORE_OPERATIONAL_CONFLICT/);
 assert.deepEqual(await repo.load('lancamentos'),{revision:1,rows:[{id:'a',quantidade:1}]});
});

test('confirmation is atomic, idempotent and rejects reused identifiers',async()=>{
 const storage=fakeStorage(),repo=createOperationalRepository(storage);
 const input={id:'confirmation_test_0001',fingerprint:'a'.repeat(64),lancamentos:[{id:'l1'}],tempos:[{id:'t1'}],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0},response:{lancamentos:[{id:'l1'}],ok:true}};
 assert.deepEqual((await repo.confirmBatch(input)).replayed,false);
 assert.deepEqual((await repo.confirmBatch(input)).replayed,true);
 await assert.rejects(repo.confirmBatch({...input,fingerprint:'b'.repeat(64)}),/FIRESTORE_OPERATIONAL_CONFIRMATION_ID_REUSED/);
 assert.equal((await repo.load('lancamentos')).revision,1);
 assert.equal((await repo.load('tempos_operacao')).revision,1);
 assert.equal((await repo.load('confirmacoes_lancamentos')).rows.length,1);
});

test('reset updates times, audit and operator state in one atomic batch',async()=>{
 const storage=fakeStorage(),repo=createOperationalRepository(storage);
 await repo.replace('tempos_operacao',0,[{id:'t1'},{id:'t2'}]);
 await repo.replace('separadores',0,[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}]);
 await repo.replace('estados_atividade',0,[{operadorId:'op1',status:'encerrado'},{operadorId:'op2',status:'encerrado'}]);
 const result=await repo.prepareResetAndCommit({
  expectedRevisions:{tempos_operacao:1,reinicios_produtividade:0,estados_atividade:1,separadores:1},
  separadores:[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}],times:[{id:'t1'},{id:'t2'}],resets:[],states:[{operadorId:'op1',status:'encerrado'},{operadorId:'op2',status:'encerrado'}],
  resetRecord:{id:'reset1',tipoEscopo:'individual',colaboradorId:'op1',colaboradoresAfetados:[{id:'op1',nome:'Operador 1'}]},removedTimeIds:['t1'],affectedOperatorIds:['op1'],updatedAt:'2026-12-28T00:00:00.000Z'
 });
 assert.deepEqual(result.tempos_operacao.rows,[{id:'t2'}]);
 assert.equal((result.estados_atividade.rows[0] as {status:string}).status,'ativo');
 assert.equal((result.estados_atividade.rows[1] as {status:string}).status,'encerrado');
 assert.equal(result.reinicios_produtividade.rows.length,1);
 await assert.rejects(repo.prepareResetAndCommit({
  expectedRevisions:{tempos_operacao:1,reinicios_produtividade:0,estados_atividade:1,separadores:1},
  separadores:[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}],times:[{id:'t1'},{id:'t2'}],resets:[],states:[{operadorId:'op1',status:'encerrado'}],
  resetRecord:{id:'reset2',tipoEscopo:'individual',colaboradorId:'op1',colaboradoresAfetados:[{id:'op1',nome:'Operador 1'}]},removedTimeIds:['t1'],affectedOperatorIds:['op1'],updatedAt:'2026-12-28T00:00:00.000Z'
 }),/FIRESTORE_OPERATIONAL_CONFLICT/);
 assert.equal((await repo.load('reinicios_produtividade')).rows.length,1);
});

test('reset rejects incomplete caller snapshots and preserves every collection',async()=>{
 const storage=fakeStorage(),repo=createOperationalRepository(storage);
 await repo.replace('tempos_operacao',0,[{id:'t1'},{id:'t2'}]);
 await repo.replace('separadores',0,[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}]);
 await repo.replace('estados_atividade',0,[{operadorId:'op1',status:'encerrado'}]);
 const base={expectedRevisions:{tempos_operacao:1,reinicios_produtividade:0,estados_atividade:1,separadores:1},
  separadores:[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}],resets:[],states:[{operadorId:'op1',status:'encerrado'}],
  resetRecord:{id:'reset2',tipoEscopo:'individual',colaboradorId:'op1',colaboradoresAfetados:[{id:'op1',nome:'Operador 1'}]},removedTimeIds:['t1'],affectedOperatorIds:['op1'],
  updatedAt:'2026-12-28T00:00:00.000Z'};
 await assert.rejects(repo.prepareResetAndCommit({...base,times:[{id:'t1'}]}),
  /FIRESTORE_OPERATIONAL_RESET_SNAPSHOT_MISMATCH/);
 assert.deepEqual((await repo.load('tempos_operacao')).rows,[{id:'t1'},{id:'t2'}]);
 assert.deepEqual((await repo.load('reinicios_produtividade')).rows,[]);
 assert.deepEqual((await repo.load('estados_atividade')).rows,[{operadorId:'op1',status:'encerrado'}]);
 await assert.rejects(repo.prepareResetAndCommit({...base,times:[{id:'t1'},{id:'t2'}],
  affectedOperatorIds:['missing']}),
  /FIRESTORE_OPERATIONAL_INVALID_RESET/);
});

test('caller mirrors the exact persisted confirmation order for later CAS operations',async()=>{
 const {readFileSync}=await import('node:fs');
 const dbSource=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 assert.match(dbSource,/tempos:\[\.\.\.tempos,\.\.\.\(this\.data\.tempos_operacao\|\|\[\]\)\]/);
 assert.match(dbSource,/this\.data\.tempos_operacao=\[\.\.\.tempos,\.\.\.\(this\.data\.tempos_operacao\|\|\[\]\)\]/);
 assert.doesNotMatch(dbSource,/this\.data\.tempos_operacao\.unshift\(\.\.\.tempos\)/);
});

test('reset caller reads fresh Firestore snapshots and does not persist legacy cache',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const reset=source.slice(source.indexOf('private async performReiniciarMetricasProdutividade'));
 const fresh=reset.slice(reset.indexOf('if(firestoreOnlyRequested())'),reset.indexOf('if(firebasePrimaryTarget())'));
 assert.match(fresh,/Promise\.all\(names\.map\(name=>repository\.load\(name\)\)\)/);
 assert.match(fresh,/times:currentTimes,resets:currentResets,states:currentStates/);
 assert.doesNotMatch(fresh,/this\.persist\(\)/);
});

test('confirmation replay reads authoritative launches and validates receipt ledger',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const method=source.slice(source.indexOf('private async consultarConfirmacao'),source.indexOf('private lancamentosDirtyToken'));
 assert.match(method,/repository\.load\('confirmacoes_lancamentos'\),repository\.load\('lancamentos'\)/);
 assert.match(method,/auditAdministrativeReceiptCompatibility\(receipts\.rows\)/);
 assert.match(method,/launches\.rows\.some/);
 assert.doesNotMatch(method,/this\.data\.lancamentos\.some/);
});

test('reset scope resolves operators from Firestore instead of the stale in-memory roster',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const reset=source.slice(source.indexOf('private async performReiniciarMetricasProdutividade'));
 const scope=reset.slice(0,reset.indexOf('const reinicioRecord:'));
 assert.match(scope,/\.load\('separadores'\)/);
 assert.match(scope,/separadoresParaReinicio=snapshot\.rows as Separador\[\]/);
 assert.match(scope,/separadoresParaReinicio\.filter\(s => s\.ativo\)/);
 assert.match(scope,/separadoresParaReinicio\.find\(s => s\.id === params\.colaboradorId\)/);
});

test('reset rejects a concurrently changed operator roster without changing times or audit',async()=>{
 const storage=fakeStorage(),repo=createOperationalRepository(storage);
 const original=[{id:'op1',nome:'Operador 1',ativo:true}];
 await repo.replace('separadores',0,original);
 await repo.replace('tempos_operacao',0,[{id:'t1'}]);
 await repo.replace('estados_atividade',0,[{operadorId:'op1',status:'encerrado'}]);
 const before=await repo.load('separadores');
 await repo.replace('separadores',before.revision,[{id:'op1',nome:'Operador 1',ativo:false}]);
 await assert.rejects(repo.prepareResetAndCommit({
  expectedRevisions:{separadores:before.revision,tempos_operacao:1,reinicios_produtividade:0,estados_atividade:1},
  separadores:original,times:[{id:'t1'}],resets:[],states:[{operadorId:'op1',status:'encerrado'}],
  resetRecord:{id:'reset-race',tipoEscopo:'todos',colaboradorId:null,colaboradoresAfetados:[{id:'op1',nome:'Operador 1'}]},
  removedTimeIds:['t1'],affectedOperatorIds:['op1'],updatedAt:'2026-12-28T00:00:00.000Z'
 }),/FIRESTORE_OPERATIONAL_CONFLICT/);
 assert.deepEqual((await repo.load('tempos_operacao')).rows,[{id:'t1'}]);
 assert.deepEqual((await repo.load('reinicios_produtividade')).rows,[]);
 assert.equal((await repo.load('estados_atividade')).rows[0] && ((await repo.load('estados_atividade')).rows[0] as {status:string}).status,'encerrado');
});

test('launch deletion uses authoritative Firestore rows and revisions',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const method=source.slice(source.indexOf('public bulkDeleteLancamentos('),source.indexOf('public bulkUpdateLancamentos('));
 assert.match(method,/repository\.load\('lancamentos'\)/);
 assert.match(method,/repository\.load\('tempos_operacao'\)/);
 assert.match(method,/planFreshLaunchDeletion\(launches\.rows as Lancamento\[\],times\.rows as TempoOperacao\[\],ids\)/);
 assert.match(method,/expectedRevision:launches\.revision/);
 assert.match(method,/expectedRevision:times\.revision/);
 assert.doesNotMatch(method,/planFreshLaunchDeletion\(this\.data\.lancamentos/);
});

test('launch edits refresh authoritative Firestore state and reject stale revisions',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const section=source.slice(source.indexOf('private async refreshLaunchesForFirestoreEdit'),source.indexOf('public resetToSeeds()'));
 assert.match(section,/repository\.load\('lancamentos'\)/);
 assert.match(section,/repository\.load\('separadores'\)/);
 assert.match(section,/if\(firestoreOnlyRequested\(\)\)await this\.refreshLaunchesForFirestoreEdit\(\)/);
 assert.match(section,/commitFreshLaunchEdits\(repository/);
 assert.match(section,/roster:\{revision:expectedRoster,rows:this\.data\.separadores\}/);
 assert.match(section,/runFreshEditWrite\(operation\)/);
});

test('Firestore-only box reads use recovered system boxes without Redis overlays',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const method=source.slice(source.indexOf('public getCaixasBase(): CaixaBase[]'),source.indexOf('public getCaixasBaseStats():'));
 assert.match(method,/if \(firestoreOnlyRequested\(\)\) return this\.data\.caixas_base;/);
 assert.ok(method.indexOf('if (firestoreOnlyRequested())')<method.indexOf('combinarCaixasPendentes('));
 const recovery=source.slice(source.indexOf('private async initializeMigratedFirestore()'),source.indexOf('private pendingLancamentosCount'));
 assert.match(recovery,/this\.data=\{\.\.\.recovered\.data/);
 assert.match(recovery,/this\.pendingCaixas=\[\];this\.primaryCaixas=\[\]/);
});

test('Firestore-only box statistics do not inflate totals using legacy cloud counts',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const method=source.slice(source.indexOf('public getCaixasBaseStats()'),source.indexOf('public getCaixasBaseStats()')+650);
 assert.match(method,/const total=firestoreOnlyRequested\(\)\?list\.length:Math\.max\(this\.cloudCaixasTotal,list\.length\)/);
 assert.match(method,/const totalSeparadas=this\.boxStatsIndex\.count\(list/);
});
