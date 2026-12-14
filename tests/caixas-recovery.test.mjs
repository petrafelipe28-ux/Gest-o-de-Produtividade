import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';

// Exercita a classe real sem credenciais nem gravações em serviços externos.
const tempDir = new URL('./.caixas-test-build/', import.meta.url);
await mkdir(tempDir, { recursive: true });
after(() => rm(tempDir, { recursive: true, force: true }));
globalThis.__caixasMocks = { getRedisClient:()=>({hget:async()=>null,hscan:async()=>['0',[]]}),};
const result = await build({
  entryPoints: ['server/db.ts'], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false,
  plugins: [{ name: 'cloud-mocks', setup(b) {
    b.onLoad({filter:/server\/firestoreBudget\.ts$/},()=>({loader:'js',contents:"export * from 'firebase/firestore';"}));
    b.onLoad({ filter: /server\/(firebase|redis)\.ts$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const names = [...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m => m[1]);
      const constants = [...source.matchAll(/export\s+const\s+(\w+)/g)].map(m => m[1]);
      return { contents: [
        ...names.map(n => `export function ${n}(...args) { return globalThis.__caixasMocks.${n}?.(...args); }`),
        ...constants.map(n => `export const ${n} = null;`)
      ].join('\n'), loader: 'js' };
    });
  }}]
});
const compiled = new URL('db.mjs', tempDir);
await (await import('node:fs/promises')).writeFile(compiled, result.outputFiles[0].text);
const { db: instance } = await import(pathToFileURL(compiled.pathname).href);
const box = (code, pedido = code) => ({ id: `cx_${code}`, caixa: code, pedido, itens: 7, data_captacao: '2026-10-22', updatedAt: '2026-10-23T00:00:00Z' });
const fresh = () => {
  process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE = 'false';
  globalThis.__caixasMocks = { getRedisClient:()=>({hget:async()=>null,hscan:async()=>['0',[]]}),};
  const db = new instance.constructor();
  db.scheduleExcelWorkbookUpdate = () => {};
  db.ensureCaixasAtualizadas = async () => {};
  return db;
};

test('boot recupera caixa permanente mesmo com cache antigo e mais de 10 mil caixas', async (t) => {
  // This test exercises validated recovery, not the explicitly enabled cache-only mode.
  const previousMode = process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE;
  process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE = 'false';
  t.after(() => {
    if (previousMode === undefined) delete process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE;
    else process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE = previousMode;
  });
  const db = fresh();
  const old = Array.from({length: 10001}, (_, i) => box(String(i)));
  const missing = box('1636864694', '537533658');
  let options;
  globalThis.__caixasMocks.loadDatabaseStateFromUpstash = async () => ({ caixas_base: old });
  globalThis.__caixasMocks.syncFromFirestore = async opts => { options = opts; return { caixas_base: [...old, missing] }; };
  await db.initialize();
  assert.equal(options.skipCaixasBaseIfHasLocal, false);
  assert.equal(db.getCaixasBaseStats().total, 10002);
  assert.equal(db.getCaixasBasePaginated({ search: '537533658' }).data[0].itens, 7);
});

test('boot sem Redis recupera Firestore e aceita coleção vazia sem restaurar snapshot antigo', async () => {
  const db = fresh();
  globalThis.__caixasMocks.loadDatabaseStateFromUpstash = async () => null;
  globalThis.__caixasMocks.syncFromFirestore = async () => ({ caixas_base: [box('NEW')] });
  await db.initialize();
  assert.equal(db.getCaixasBaseStats().total, 1);
  globalThis.__caixasMocks.syncFromFirestore = async () => ({ caixas_base: [] });
  await db.forceReloadFromFirestore();
  assert.equal(db.getCaixasBaseStats().total, 0);
});

test('cadastro falho não publica caixa fantasma; cadastro confirmado atualiza total e versão do cache', async () => {
  const db = fresh();
  const version = db.getCaixasBaseCacheVersion();
  globalThis.__caixasMocks.saveDocumentToFirestore = async () => { throw Error('permission-denied'); };
  await assert.rejects(db.upsertCaixa(box('NEW')), /permission-denied/);
  assert.equal(db.getCaixasBaseStats().total, 0);
  assert.equal(db.getCaixasBaseCacheVersion(), version);
  globalThis.__caixasMocks.saveDocumentToFirestore = async () => true;
  await db.upsertCaixa(box('NEW'));
  assert.equal(db.getCaixasBaseStats().total, 1);
  assert.notEqual(db.getCaixasBaseCacheVersion(), version);
});

test('importação falha mantém base e valores anteriores; sucesso publica os novos dados', async () => {
  const db = fresh();
  await db.upsertCaixa(box('OLD'));
  globalThis.__caixasMocks.batchSaveToFirestore = async () => { throw Error('offline'); };
  const rows = [{ caixa: 'OLD', pedido: 'ALTERADO', itens: 99 }, { caixa: 'NEW', pedido: '537533658', itens: 7 }];
  await assert.rejects(db.bulkUpsertCaixas(rows), /offline/);
  assert.equal(db.getCaixasBaseStats().total, 1);
  assert.equal(db.getCaixasBase()[0].itens, 7);
  globalThis.__caixasMocks.batchSaveToFirestore = async (_, data) => data.length;
  await db.bulkUpsertCaixas(rows);
  assert.equal(db.getCaixasBaseStats().total, 2);
  assert.equal(db.getCaixasBasePaginated({ search: '537533658' }).total, 1);
});

test('Recarregar usa coleção permanente, troca versão do cache e preserva base em falha', async () => {
  const db = fresh();
  const before = db.getCaixasBaseCacheVersion();
  globalThis.__caixasMocks.carregarSnapshotCaixas = async () => ({revision:'1:new',items:[box('NEW', '537533658')]});
  await db.recarregarCaixasBase();
  assert.notEqual(db.getCaixasBaseCacheVersion(), before);
  assert.equal(db.getCaixasBasePaginated({ search: '537533658' }).total, 1);
  globalThis.__caixasMocks.carregarSnapshotCaixas = async () => { throw Error('unavailable'); };
  await assert.rejects(db.recarregarCaixasBase(), /unavailable/);
  assert.equal(db.getCaixasBaseStats().total, 1);
});

test('consulta indisponível não vira ausência e sessões de cache são diferentes após reinício', async () => {
  const db = fresh();
  assert.notEqual(db.getCaixasBaseCacheVersion(), fresh().getCaixasBaseCacheVersion());
  globalThis.__caixasMocks.getFirestoreDb = () => null;
  await assert.rejects(db.findCaixaByCode('537533658'), /não foi classificada como avulsa/);
});

test('recarga concorrente preserva cadastro confirmado durante a leitura e compartilha a consulta', async () => {
  const db = fresh();
  let finishRead;
  let reads = 0;
  globalThis.__caixasMocks.carregarSnapshotCaixas = () => {
    reads++;
    return new Promise(resolve => { finishRead = items => resolve({revision:'1:old',items}); });
  };
  const first = db.recarregarCaixasBase();
  const second = db.recarregarCaixasBase();
  await db.upsertCaixa(box('NEW', '537533658'));
  finishRead([box('OLD')]);
  await Promise.all([first, second]);
  assert.equal(reads, 1);
  assert.equal(db.getCaixasBaseStats().total, 2);
  assert.equal(db.getCaixasBasePaginated({ search: '537533658' }).data[0].itens, 7);
});


test('página posterior à última volta para a última página válida, inclusive base vazia', async () => {
  const db=fresh();
  db.mergeCaixasWithMemory(Array.from({length:51},(_,i)=>box(String(i))));
  const result=db.getCaixasBasePaginated({limit:50,offset:100});
  assert.equal(result.page,2);assert.equal(result.data.length,1);
  await db.clearAllCaixas();
  const empty=db.getCaixasBasePaginated({limit:50,offset:100});
  assert.equal(empty.page,1);assert.equal(empty.total,0);assert.deepEqual(empty.data,[]);
});

test('sincronização por Upstash aplica alterações externas sem validar Firebase novamente', async () => {
  const db=fresh();
  globalThis.__caixasMocks.loadDurableCaixasFromUpstash=async()=>({revision:'2:new',items:[box('EXTERNAL','537533658')]});
  globalThis.__caixasMocks.carregarSnapshotCaixas=()=>{throw Error('Consulta Firebase desnecessária');};
  const result=await db.reloadCaixasSnapshot(false);
  assert.equal(result.validated,false);
  assert.equal(db.getCaixasBasePaginated({search:'537533658'}).total,1);
  const version=db.getCaixasBaseCacheVersion();
  await db.reloadCaixasSnapshot(false);
  assert.equal(db.getCaixasBaseCacheVersion(),version);
});

test('limpeza e novo cadastro simultâneos respeitam a ordem e não perdem a nova caixa', async () => {
  const db=fresh();await db.upsertCaixa(box('OLD'));
  let finishDelete;
  globalThis.__caixasMocks.batchDeleteFromFirestore=()=>new Promise(resolve=>{finishDelete=resolve;});
  const clearing=db.clearAllCaixas();
  const adding=db.upsertCaixa(box('NEW'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(db.getCaixasBase()[0].caixa,'OLD');
  finishDelete();await Promise.all([clearing,adding]);
  assert.deepEqual(db.getCaixasBase().map(item=>item.caixa),['NEW']);
});

test('restauração aguarda persistência e não publica memória nem sucesso quando falha', async () => {
  const db=fresh();await db.upsertCaixa(box('OLD'));
  globalThis.__caixasMocks.batchSaveToFirestore=async()=>{throw Error('offline');};
  await assert.rejects(db.restoreFullDatabase({caixas_base:[box('RESTORED')]}),/offline/);
  assert.equal(db.getCaixasBase()[0].caixa,'OLD');
  globalThis.__caixasMocks.batchSaveToFirestore=async(_,items)=>items.length;
  globalThis.__caixasMocks.checkpointCaixasRestauradas=async()=>true;
  const result=await db.restoreFullDatabase({caixas_base:[box('RESTORED')]});
  assert.equal(result.success,true);
  assert.equal(db.getCaixasBase()[0].caixa,'RESTORED');
});


test('inicialização parcial preserva cadastros e informa falha isolada das caixas', async () => {
  const db=fresh();let writes=0;
  globalThis.__caixasMocks.syncFromFirestore=async()=>({
    separadores:[{id:'SEP',nome:'Operador',ativo:true}],
    lancamentos:[{id:'LAN',caixa:'123'}], reinicios_produtividade:[],
    caixas_base_status:{ready:false,error:'Cópia divergente',snapshotCount:18084,sourceCount:18085}
  });
  globalThis.__caixasMocks.saveDatabaseStateToUpstash=async()=>{writes++;};
  assert.equal(await db.initialize(),false);
  assert.equal(db.getSeparadores().length,1);
  assert.equal(db.getLancamentos().length,1);
  assert.equal(db.getFirebaseStatus().connected,true);
  assert.equal(db.getFirebaseStatus().caixasBase.ready,false);
  assert.equal(db.getFirebaseStatus().caixasBase.sourceCount,18085);
  assert.equal(writes,0);
});

test('boot carrega separadores do Upstash mesmo sem caixas e com Firebase indisponível', async () => {
 const db=fresh();
 globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({caixas_base:[],separadores:[{id:'s1',nome:'Operador',ativo:true}],lancamentos:[]});
 globalThis.__caixasMocks.syncFromFirestore=async()=>null;
 await db.initialize();
 assert.equal(db.getFullDatabase().separadores.length,1);
 assert.equal(db.getFullDatabase().separadores[0].id,'s1');
});

test('reinício preserva zeragem e corte de métricas sem caixas nem Firebase', async()=>{
 const db=fresh();
 globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({caixas_base:[],corte_metricas_data:'2026-10-23',exclusoes_metricas_antigas:[{id:'audit'}],reinicios_produtividade:[{id:'r1',tipoEscopo:'todos',dataInicio:'2026-10-23',dataFim:'2026-10-23',timestampReinicioMs:123}]});
 globalThis.__caixasMocks.syncFromFirestore=async()=>null;
 await db.initialize();
 assert.equal(db.getReinicioAtivo('operador','2026-10-23').id,'r1');
 assert.equal(db.getFullDatabase().corte_metricas_data,'2026-10-23');
 assert.equal(db.getFullDatabase().exclusoes_metricas_antigas[0].id,'audit');
});

test('zerar remove tempos do escopo e confirma Firebase e Upstash sem tocar lançamentos',async()=>{
 const db=fresh();const state=db.getFullDatabase();
 state.separadores=[{id:'s1',nome:'Operador',ativo:true}];
 const now=Date.now();
 state.tempos_operacao=[{id:'old',operadorId:'s1',timestampConfirmacao:new Date(now-10000).toISOString()},{id:'other',operadorId:'s2',timestampConfirmacao:new Date(now-10000).toISOString()},{id:'new',operadorId:'s1',timestampConfirmacao:new Date(now+60000).toISOString()}];
 state.lancamentos=[{id:'production'}];let deleted,cache;
 globalThis.__caixasMocks.excluirTemposOperacaoFirestore=async filtro=>{deleted=filtro;return 1;};
 globalThis.__caixasMocks.saveDocumentToFirestore=async()=>true;
 globalThis.__caixasMocks.confirmarExclusaoMetricasUpstash=async tempos=>{cache=tempos.map(t=>t.id);};
 await db.reiniciarMetricasProdutividade({colaboradorId:'s1',periodo:'hoje',adminEmail:'test',adminNome:'test'});
 assert.equal(deleted.operadorId,'s1');assert.deepEqual(cache,['other','new']);
 assert.deepEqual(state.lancamentos,[{id:'production'}]);
 globalThis.__caixasMocks.excluirTemposOperacaoFirestore=async()=>{throw Error('quota');};
 await assert.rejects(db.reiniciarMetricasProdutividade({colaboradorId:'s1',periodo:'hoje',adminEmail:'test',adminNome:'test'}),/quota/);
 globalThis.__caixasMocks.excluirTemposOperacaoFirestore=async()=>0;
 globalThis.__caixasMocks.confirmarExclusaoMetricasUpstash=async()=>{throw Error('cache indisponível');};
 await assert.rejects(db.reiniciarMetricasProdutividade({colaboradorId:'s1',periodo:'hoje',adminEmail:'test',adminNome:'test'}),/cache indisponível/);
});



test('expired history recovery failure preserves cadastros and blocks partial publication/confirmation', async()=>{
 const db=fresh();let writes=0, options;
 globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({caixas_base:[],separadores:[{id:'s1',nome:'Operador',ativo:true}],lancamentosRecoveryError:'RESOURCE_EXHAUSTED'});
 globalThis.__caixasMocks.syncFromFirestore=async opts=>{options=opts;return {separadores:[],caixas_base:[]};};
 globalThis.__caixasMocks.saveDatabaseStateToUpstash=async()=>{writes++;};
 assert.equal(await db.initialize(),false); assert.equal(options.skipLancamentos,true);assert.equal(writes,0);
 assert.equal(db.getSeparadores().length,1);assert.throws(()=>db.getLancamentos(),/indisponível/);
 await assert.rejects(db.addLancamento({}),/indisponível/);
 await assert.rejects(db.deleteLancamento('any'),/indisponível/);
 await assert.rejects(db.updateLancamento('any',{}),/indisponível/);
 await assert.rejects(db.bulkDeleteLancamentos(['any']),/indisponível/);
 await assert.rejects(db.bulkUpdateLancamentos(['any'],{}),/indisponível/);
});

test('expired reset cache failure never reactivates pre-reset productivity',async()=>{
 const db=fresh();let opts,writes=0;
 globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({lancamentos:[],reiniciosRecoveryError:'quota',separadores:[{id:'s',nome:'S',ativo:true}]});
 globalThis.__caixasMocks.syncFromFirestore=async options=>{opts=options;return {lancamentos:[],separadores:[]};};
 globalThis.__caixasMocks.saveDatabaseStateToUpstash=async()=>{writes++;};
 assert.equal(await db.initialize(),false);assert.equal(opts.skipReinicios,true);assert.equal(writes,0);
 assert.equal(db.getFirebaseStatus().reiniciosCache.ready,false);
 assert.throws(()=>db.getMetricasProdutividadeOperadores(),/zeragens indisponível/);
 await assert.rejects(db.addLancamento({}),/zeragens indisponível/);
});

test('complete caches skip redundant history reads during boot', async()=>{
 const db=fresh();let options;
 globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({lancamentos:[{id:'kept',caixa:'kept',pedido:'p-kept',separador_id:'s',data:'2026-12-01T12:00:00Z'}],reinicios_produtividade:[],separadores:[{id:'s',nome:'S',ativo:true}]});
 globalThis.__caixasMocks.syncFromFirestore=async opts=>{options=opts;return {separadores:[]};};
 globalThis.__caixasMocks.saveDatabaseStateToUpstash=async()=>{};
 assert.equal(await db.initialize(),true);
 assert.equal(options.skipLancamentos,true);assert.equal(options.skipReinicios,true);
 assert.equal(db.getLancamentos()[0].id,'kept');
});

test('explicit recovery unblocks only after both complete collections return',async()=>{
 const db=fresh();let writes=0;
 globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({lancamentosRecoveryError:'quota',reiniciosRecoveryError:'quota'});
 globalThis.__caixasMocks.syncFromFirestore=async()=>({});
 globalThis.__caixasMocks.saveDatabaseStateToUpstash=async()=>{writes++;};
 assert.equal(await db.initialize(),false);
 globalThis.__caixasMocks.syncFromFirestore=async()=>({lancamentos:[]});
 assert.equal(await db.forceReloadFromFirestore(),false);assert.equal(writes,0);
 assert.throws(()=>db.getMetricasProdutividadeOperadores(),/indisponível/);
 globalThis.__caixasMocks.syncFromFirestore=async opts=>{
   assert.equal(opts.recoverAllLancamentos,true);
   return {lancamentos:[],reinicios_produtividade:[]};
 };
 assert.equal(await db.forceReloadFromFirestore(),true);assert.equal(writes,1);
 assert.deepEqual(db.getLancamentos(),[]);
 assert.equal(db.getFirebaseStatus().reiniciosCache.ready,true);
});

test('failed launch edit does not publish an optimistic value', async () => {
 const db=fresh();
 const row={id:'l1',caixa:'CX1',pedido:'P1',itens:7,observacoes:'anterior'};
 db.getFullDatabase().lancamentos=[row];
 globalThis.__caixasMocks.marcarMutacaoLancamentos=async()=> 'edit-token';
 globalThis.__caixasMocks.batchSaveToFirestore=async()=>{throw Error('Firestore offline');};
 await assert.rejects(db.updateLancamento('l1',{itens:9}),/offline/);
 assert.equal(row.itens,7);
 assert.equal(db.getFullDatabase().lancamentos[0].itens,7);
});

test('editing cannot duplicate another launch or change the Base Geral', async () => {
 const db=fresh();
 const rows=[{id:'l1',caixa:'BOX-121',pedido:'P-34',itens:7},{id:'l2',caixa:'BOX-456',pedido:'P-91',itens:4}];
 db.getFullDatabase().lancamentos=rows;
 db.getFullDatabase().caixas_base=[box('BOX-121')];
 await assert.rejects(db.updateLancamento('l1',{caixa:'CX-456'}), /Já existe/);
 globalThis.__caixasMocks.marcarMutacaoLancamentos=async()=> 'edit-token';
 globalThis.__caixasMocks.batchSaveToFirestore=async(collection,data)=>{assert.equal(collection,'lancamentos');return data.length;};
 globalThis.__caixasMocks.publicarMutacaoLancamentos=async()=>{};
 await db.updateLancamento('l1',{itens:9});
 assert.equal(db.getFullDatabase().lancamentos[0].itens,9);
 assert.equal(db.getFullDatabase().caixas_base[0].itens,7);
});

test('an unconfirmed password change leaves existing credentials valid', async () => {
 const db=fresh();
 const user={id:'sup-fixture',email:'test@example.invalid',passwordHash:'existing-hash',passwordSalt:'existing-salt'};
 db.getFullDatabase().supervisores=[user];
 globalThis.__caixasMocks.saveDocumentToFirestore=async()=>{throw Error('Firestore offline');};
 await assert.rejects(db.updateSupervisorPassword(user.id,'synthetic-test-password'),/offline/);
 assert.equal(db.getSupervisorById(user.id).passwordHash,'existing-hash');
 assert.equal(db.getSupervisorById(user.id).passwordSalt,'existing-salt');
});

test('damaged legacy box journal forces authoritative recovery even if unverified cache was allowed', async () => {
 const db=fresh();
 process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE='true';
 try {
  globalThis.__caixasMocks.loadDatabaseStateFromUpstash=async()=>({
    caixasRecoveryRequired:true,caixas_base:[box('DELETED')],lancamentos:[{id:'kept',caixa:'kept',pedido:'p-kept',separador_id:'s',data:'2026-12-01T12:00:00Z'}],reinicios_produtividade:[]
  });
  globalThis.__caixasMocks.syncFromFirestore=async opts=>{
    assert.equal(opts.skipCaixasBaseIfHasLocal,false);
    assert.equal(opts.skipLancamentos,true);
    return {caixas_base:[box('CURRENT')]};
  };
  assert.equal(await db.initialize(),true);
  assert.equal(db.getFirebaseStatus().caixasBase.validated,true);
  assert.deepEqual(db.getFullDatabase().caixas_base.map(x=>x.caixa),['CURRENT']);
  assert.equal(db.getLancamentos()[0].id,'kept');
 } finally { delete process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE; }
});

