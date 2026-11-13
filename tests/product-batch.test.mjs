import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build, transform } from 'esbuild';

const compiled = (await build({ entryPoints: ['server/productBatch.ts'], bundle: true, write: false, platform: 'node', format: 'esm' })).outputFiles[0].text;
const fromCode = code => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const { parseProductBatch, commitProductBatch, ProductBatchError, PRODUCT_BATCH_LIMIT } = await fromCode(compiled);
const actor = { id: 'synthetic-user', name: 'Operador de Teste' };
const key = 'synthetic-batch-key';
const rows = [{ codigo: ' A ', validade: '2026-12-01', operador: 'ignore' }, { codigo: 'B', validade: '2026-12-02' }];

function fakeStore() {
  const receipts = new Map(), products = new Map();
  let failCommit = false, loseResponse = false, serial = Promise.resolve();
  return {
    receipts, products,
    fail: () => { failCommit = true; },
    loseResponse: () => { loseResponse = true; },
    persist: batch => commitProductBatch(batch, callback => {
      const result = serial.then(async () => {
        const pending = [];
        let receipt;
        const response = await callback({
          readReceipt: async () => receipts.get(batch.batchId) || null,
          writeProduct: value => pending.push(value),
          writeReceipt: value => { receipt = value; }
        });
        if (failCommit) { failCommit = false; throw new Error('synthetic commit failure'); }
        pending.forEach(value => products.set(value.id, value));
        if (receipt) receipts.set(batch.batchId, receipt);
        if (loseResponse) { loseResponse = false; throw new Error('synthetic lost response'); }
        return response;
      });
      serial = result.catch(() => {});
      return result;
    })
  };
}

test('batch rejects invalid input before the persistence boundary', () => {
  assert.throws(() => parseProductBatch(rows, undefined, actor), { status: 400 });
  assert.throws(() => parseProductBatch(Array(PRODUCT_BATCH_LIMIT + 1).fill(rows[0]), key, actor), { status: 400 });
  assert.throws(() => parseProductBatch([{ codigo: 123, validade: 'x' }], key, actor), { status: 400 });
});

test('transaction failure publishes no products or receipt', async () => {
  const store = fakeStore(), batch = parseProductBatch(rows, key, actor);
  store.fail();
  await assert.rejects(store.persist(batch), /synthetic commit failure/);
  assert.equal(store.products.size, 0);
  assert.equal(store.receipts.size, 0);
  assert.equal((await store.persist(batch)).replayed, false);
});

test('lost response and concurrent retries recover one batch with stable IDs', async () => {
  const store = fakeStore(), batch = parseProductBatch(rows, key, actor);
  store.loseResponse();
  await assert.rejects(store.persist(batch), /synthetic lost response/);
  const results = await Promise.all(Array.from({ length: 5 }, () => store.persist(batch)));
  assert.ok(results.every(result => result.replayed));
  assert.deepEqual(results[0].products, [...store.products.values()]);
  assert.equal(store.products.size, rows.length);
  assert.equal(results[0].products[0].operador, actor.name);
  assert.equal(results[0].products[0].codigo, 'A');
  await assert.rejects(store.persist(parseProductBatch(rows.slice(1), key, actor)), { status: 409 });
  assert.notEqual(parseProductBatch(rows, key, { ...actor, id: 'another-user' }).batchId, batch.batchId);
});

test('replay does not recreate a subsequently removed product', async () => {
  const store = fakeStore(), batch = parseProductBatch(rows, key, actor);
  const saved = await store.persist(batch);
  store.products.delete(saved.products[0].id);
  assert.equal((await store.persist(batch)).replayed, true);
  assert.equal(store.products.size, 1);
});

const server = await readFile('server.ts', 'utf8');
const start = server.indexOf("app.post('/api/produtos/lote'");
const end = server.indexOf('// ROTA 3:', start);
const route = await fromCode((await transform(`export function install(app, parseProductBatch, ProductBatchError, salvarProdutosLote) {${server.slice(start, end)}}`, { loader: 'ts', format: 'esm' })).code);

test('HTTP success requires persistence and distinguishes a replay from a conflict', async () => {
  let handler;
  const store = fakeStore();
  route.install({ post: (_, fn) => { handler = fn; } }, parseProductBatch, ProductBatchError, store.persist);
  const call = async (products = rows) => {
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    await handler({ body: { produtos: products }, get: () => key, authenticatedUser: actor }, res);
    return res;
  };
  store.fail();
  assert.equal((await call()).code, 503);
  const confirmed = await call();
  assert.equal(confirmed.code, 200);
  assert.equal(confirmed.body.reenvio, false);
  assert.equal((await call()).body.reenvio, true);
  assert.equal((await call(rows.slice(1))).code, 409);
});
