import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const dir = new URL('./.confirmation-test-build/', import.meta.url);
await mkdir(dir, { recursive: true });
after(() => rm(dir, { recursive: true, force: true }));
globalThis.__confirmationMocks = {};
globalThis.__confirmationApi = {};
const compiled = await build({ entryPoints: ['server/db.ts'], bundle: true,
  platform: 'node', format: 'esm', packages: 'external', write: false,
  plugins: [{ name: 'fake-cloud', setup(b) {
    b.onLoad({filter:/server[\\/]firestoreBudget\.ts$/},()=>({loader:'js',contents:"export * from 'firebase/firestore';"}));
    b.onLoad({ filter: /server[\\/](firebase|redis)\.ts$/ }, async ({path}) => {
      const source = await readFile(path, 'utf8');
      const names = [...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m => m[1]);
      const constants = [...source.matchAll(/export\s+const\s+(\w+)/g)].map(m => m[1]);
      return { loader: 'js', contents: [
        ...names.map(n => `export function ${n}(...a) { return globalThis.__confirmationMocks.${n}?.(...a); }`),
        ...constants.map(n => `export const ${n} = null;`)
      ].join('\n') };
    });
    b.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: 'fake-firestore', namespace: 'fake' }));
    b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents:
      ['doc', 'getDocFromServer', 'runTransaction', 'collection', 'query', 'where', 'getDocsFromServer', 'limit', 'startAfter'].map(n => `export const ${n} = (...a) => globalThis.__confirmationApi.${n}(...a);`).join('\n') }));
  }}]
});
await writeFile(new URL('db.mjs', dir), compiled.outputFiles[0].text);
const { db: instance } = await import(new URL('db.mjs', dir).href);
const clone = value => value == null ? value : structuredClone(value);
const row = (caixa = 'A', separador_id = 's1') => ({ caixa, separador_id, pedido: `P-${caixa}`, itens: 4, autor: 'Teste', autor_email: 'teste@example.com' });
const request = n => `confirmation_test_${n}`;

function setup() {
  const cloud = new Map(), state = { fail: false, lostAck: false, committed: 0, cacheFailed: false, collision: null };
  const snapshot = key => ({ exists: () => cloud.has(key) || !!state.collision && key.startsWith(`${state.collision}/`), data: () => clone(cloud.get(key) ?? { sentinel: 'preserved' }) });
  globalThis.__confirmationApi = {
    doc: (_db, collection, id) => `${collection}/${id}`,
    getDocFromServer: async key => snapshot(key),
    runTransaction: async (_db, callback) => {
      const staged = new Map();
      const result = await callback({ get: async key => snapshot(key), set: (key, value) => staged.set(key, clone(value)) });
      if (state.fail) throw Error('Firestore offline');
      if (staged.size) {
        for (const [key, value] of staged) cloud.set(key, value);
        state.committed++;
      }
      if (state.lostAck) { state.lostAck = false; throw Error('Resposta perdida após commit'); }
      return result;
    }
  };
  globalThis.__confirmationMocks = {
    getRedisClient:()=>({hget:async()=>null}), getFirestoreDb: () => ({}), getOperadorUltimoBip: async () => null,
    saveLancamentosToUpstash: async () => { if (state.cacheFailed) throw Error('Redis offline'); },
    saveTemposOperacaoToUpstash: async () => {}, setOperadorUltimoBip: async () => {}
  };
  const fresh = () => {
    const db = new instance.constructor();
    db.persist = () => {};
    db.findCaixaByCode = async () => undefined;
    return db;
  };
  return { db: fresh(), fresh, cloud, state };
}

test('single success is returned only after canonical launch and interval are committed', async () => {
  const {db, cloud, state} = setup();
  const result = await db.addLancamento(row(), request(1));
  assert.ok(cloud.has(`lancamentos/${result.lancamento.id}`));
  assert.equal(db.getLancamentos().length, 1);
  assert.equal(db.getTemposOperacao().length, 1);
  assert.equal(state.committed, 1);
});
test('failed single leaves no memory launch, interval, receipt or cursor', async () => {
  const {db, cloud, state} = setup(); state.fail = true;
  await assert.rejects(db.addLancamento(row(), request(2)), /offline/);
  assert.equal(db.getLancamentos().length, 0);
  assert.equal(db.getTemposOperacao().length, 0);
  assert.equal(cloud.size, 0);
  state.fail = false;
  assert.equal((await db.addLancamento(row(), request(2))).replayed, false);
});
test('batch failure commits nothing and same attempt can be retried', async () => {
  const {db, cloud, state} = setup(); state.fail = true;
  await assert.rejects(db.bulkAddLancamentos([row('A'),row('B')], request(3)), /offline/);
  assert.equal(db.getLancamentos().length, 0); assert.equal(cloud.size, 0);
  state.fail = false;
  assert.equal((await db.bulkAddLancamentos([row('A'),row('B')], request(3))).totalInserted, 2);
  assert.equal(db.getTemposOperacao().length, 1);
});
test('error staging a later row never publishes earlier rows', async () => {
  const {db, cloud} = setup();
  db.findCaixaByCode = async code => { if (code === 'B') throw Error('lookup offline'); };
  await assert.rejects(db.bulkAddLancamentos([row('A'),row('B')], request(4)), /lookup/);
  assert.equal(db.getLancamentos().length, 0); assert.equal(cloud.size, 0);
});
test('one interval per separator per confirmation, not per picklist', async () => {
  const {db} = setup();
  const result = await db.bulkAddLancamentos([row('A'),row('B'),row('C','s2')], request(5));
  assert.equal(result.totalInserted, 3);
  assert.equal(new Set(result.lancamentos.map(l => l.loteConfirmacaoId)).size, 1);
  const tempos = db.getTemposOperacao();
  assert.equal(tempos.length, 2);
  assert.equal(new Set(tempos.map(t => t.operadorId)).size, 2);
  assert.ok(tempos.every(t => t.loteId === request(5)));
});
test('same attempt replays without new writes or duplicate metrics', async () => {
  const {db, state} = setup();
  const first = await db.bulkAddLancamentos([row('A'),row('B')], request(6));
  const retry = await db.bulkAddLancamentos([row('A'),row('B')], request(6));
  assert.equal(retry.replayed, true);
  assert.deepEqual(retry.lancamentos, JSON.parse(JSON.stringify(first.lancamentos)));
  assert.equal(state.committed, 1); assert.equal(db.getTemposOperacao().length, 1);
});
test('lost acknowledgement then server restart recovers same saved result', async () => {
  const {db, fresh, state} = setup(); state.lostAck = true;
  await assert.rejects(db.bulkAddLancamentos([row('A'),row('B')], request(7)), /perdida/);
  assert.equal(db.getLancamentos().length, 0);
  const restarted = fresh();
  const retry = await restarted.bulkAddLancamentos([row('A'),row('B')], request(7));
  assert.equal(retry.replayed, true); assert.equal(retry.totalInserted, 2);
  assert.equal(state.committed, 1); assert.equal(restarted.getTemposOperacao().length, 1);
});
test('reusing an attempt ID with changed input is rejected', async () => {
  const {db, state} = setup();
  await db.addLancamento(row('A'), request(8));
  await assert.rejects(db.addLancamento(row('B'), request(8)), /outro conteúdo/);
  assert.equal(state.committed, 1);
});
test('concurrent duplicate submissions in this server serialize', async () => {
  const {db, state} = setup();
  const result = await Promise.allSettled([db.addLancamento(row(),request(9)),db.addLancamento(row(),request(10))]);
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(state.committed, 1);
});
test('Redis failure after commit does not report an already-saved lot as failed', async () => {
  const {db, state, cloud} = setup(); state.cacheFailed = true;
  const result = await db.addLancamento(row(),request(11));
  assert.ok(cloud.has(`lancamentos/${result.lancamento.id}`));
});
test('replay does not restore manually deleted launches or intervals', async () => {
  const {db, fresh, cloud} = setup();
  const first = await db.addLancamento(row(),request(12));
  for (const key of cloud.keys()) if (key.startsWith('tempos_operacao/')) cloud.delete(key);
  const restarted = fresh();
  await restarted.addLancamento(row(),request(12));
  assert.equal(restarted.getTemposOperacao().length, 0);
  cloud.delete(`lancamentos/${first.lancamento.id}`);
  await assert.rejects(fresh().addLancamento(row(),request(12)), /removido/);
});
test('all-duplicate batch returns zero and creates no new interval', async () => {
  const {db} = setup();
  await db.addLancamento(row(),request(13));
  const result = await db.bulkAddLancamentos([row()],request(14));
  assert.equal(result.totalInserted,0); assert.equal(result.duplicatesCount,1);
  assert.equal(db.getTemposOperacao().length,1);
});
test('transaction write limit is enforced without partial publication', async () => {
  const {db, cloud} = setup();
  await assert.rejects(db.bulkAddLancamentos(Array.from({length:170},(_,i)=>row(`C${i}`,`S${i}`)),request(15)),/grande/);
  assert.equal(cloud.size,0); assert.equal(db.getLancamentos().length,0);
});
test('missing Firebase never acknowledges a confirmation', async () => {
  const {db} = setup();
  globalThis.__confirmationMocks.getFirestoreDb = () => null;
  await assert.rejects(db.bulkAddLancamentos([row()],request(16)), /indisponível/);
  assert.equal(db.getLancamentos().length,0);
});
test('an existing launch ID prevents the entire confirmation from committing', async () => {
  const {db,cloud,state}=setup(); state.collision='lancamentos';
  await assert.rejects(db.addLancamento(row(),request(20)), /já existente/);
  assert.equal(state.committed,0); assert.equal(cloud.size,0);
});
test('an existing interval ID prevents the entire confirmation from committing', async () => {
  const {db,cloud,state}=setup(); state.collision='tempos_operacao';
  await assert.rejects(db.addLancamento(row(),request(21)), /já existente/);
  assert.equal(state.committed,0); assert.equal(cloud.size,0);
});
test('historical report counts one confirmation, not launches plus interval record', async () => {
  const {db} = setup();
  db.data.separadores = [{id:'s1',nome:'Teste',ativo:true}];
  const result = await db.bulkAddLancamentos([row('A'),row('B'),row('C')],request(17));
  const day = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
  const report = db.getRelatorioHistoricoBipes({dataInicio:day,dataFim:day});
  assert.equal(report.totalLotesGeral,1);
  assert.equal(report.totalCaixasGeral,3);
  assert.equal(report.totalIntervalosValidosGeral,0);
  assert.equal(new Set(result.lancamentos.map(l=>l.loteConfirmacaoId)).size,1);
});
test('failed confirmation does not reopen an operator or advance last beep', async () => {
  const {db,state} = setup(); let reopened = 0, advanced = 0;
  db.getEstadoAtividadeOperador = () => ({status:'encerrado'});
  db.reabrirAtividadeOperador = async () => { reopened++; };
  globalThis.__confirmationMocks.setOperadorUltimoBip = async () => { advanced++; };
  state.fail = true;
  await assert.rejects(db.addLancamento(row(),request(18)), /offline/);
  assert.equal(reopened,0); assert.equal(advanced,0);
  state.fail = false;
  await db.addLancamento(row(),request(18));
  assert.equal(reopened,1); assert.equal(advanced,1);
});
test('replaying an old confirmation does not reopen activity or rewind Redis beep', async () => {
  const {db} = setup();
  await db.addLancamento(row(),request(19));
  let reopened = 0, advanced = 0;
  db.getEstadoAtividadeOperador = () => ({status:'encerrado',updatedAt:new Date().toISOString()});
  db.reabrirAtividadeOperador = async () => { reopened++; };
  globalThis.__confirmationMocks.setOperadorUltimoBip = async () => { advanced++; };
  await db.addLancamento(row(),request(19));
  assert.equal(reopened,0); assert.equal(advanced,0);
});

