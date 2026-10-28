import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const source = readFileSync(new URL('../server/redis.ts', import.meta.url), 'utf8');
// Execute actual functions with a fake connection, without accessing production.
const start = source.indexOf('const INDEX_BATCH_COMMANDS');
const end = source.indexOf('/**\n * Invalida todas', start);
const code = stripTypeScriptTypes(source.slice(start, end).replaceAll('export ', ''));
function load(client) {
  const context = vm.createContext({ Buffer, console: { log() {}, warn() {} },
    getRedisClient: () => client });
  vm.runInContext(code, context);
  return vm.runInContext('({writeCaixaIndexes, updateRedisCaixa, invalidateRedisCaixas})', context);
}
function fake() {
  const batches = [], deleted = [];
  return { batches, deleted,
    del: async (...keys) => { deleted.push(keys); },
    pipeline() {
      const commands = [];
      return { set(key, value) { commands.push([key, value]); },
        async exec() { batches.push(commands); return commands.map(() => [null, 'OK']); } };
    }
  };
}
test('numeric code is written once per alias, with bounded batches and no TTL', async () => {
  const client = fake();
  const rows = Array.from({ length: 1001 }, (_, i) => ({ id: `cx_${i}`, caixa: String(i) }));
  await load(client).writeCaixaIndexes(client, rows);
  const writes = client.batches.flat();
  assert.equal(writes.length, 2002);
  assert.ok(client.batches.every(batch => batch.length <= 100));
  assert.equal(new Set(writes.map(([key]) => key)).size, 2002);
  assert.ok(writes.every(args => args.length === 2));
});
test('large payloads trigger byte limit before command limit', async () => {
  const client = fake();
  await load(client).writeCaixaIndexes(client, Array.from({ length: 20 }, (_, i) =>
    ({ id: String(i), caixa: String(i), value: 'a'.repeat(60000) })));
  assert.ok(client.batches.length > 1);
  assert.ok(client.batches.every(batch => batch.reduce((sum, [key, value]) =>
    sum + Buffer.byteLength(key) + Buffer.byteLength(value), 0) <= 256 * 1024));
});
test('legacy mixed-case aliases remain readable', async () => {
  const client = fake();
  await load(client).writeCaixaIndexes(client, [{ id: 'a', caixa: ' ab ' }]);
  assert.deepEqual(client.batches.flat().map(([key]) => key), ['caixa:a', 'caixa:code: ab ', 'caixa:code:AB']);
});
test('pipeline command errors stop remaining batches', async () => {
  let calls = 0;
  const client = { pipeline: () => ({ set() {}, exec: async () => {
    calls++; return Array.from({ length: 100 }, () => [new Error('quota'), null]);
  } }) };
  await assert.rejects(load(client).writeCaixaIndexes(client,
    Array.from({ length: 200 }, (_, i) => ({ id: String(i), caixa: String(i) }))), /quota/);
  assert.equal(calls, 1);
});
test('single update invalidates derived list without reading or rewriting it', async () => {
  const client = fake();
  await load(client).updateRedisCaixa({ id: 'cx_1', caixa: '1' });
  assert.deepEqual(client.deleted, [['caixas:lista']]);
  assert.equal(client.batches.flat().length, 2);
});
test('invalidation follows empty SCAN pages and bounds deletion, never uses KEYS', async () => {
  const client = fake();
  const cursors = [];
  client.scan = async (cursor, ...args) => {
    cursors.push(cursor);
    assert.deepEqual(args, ['MATCH', 'caixas:lista_base_*', 'COUNT', 100]);
    return cursor === '0' ? ['10', []] : ['0', Array.from({ length: 251 }, (_, i) => `caixas:lista_base_${i}`)];
  };
  await load(client).invalidateRedisCaixas();
  assert.deepEqual(cursors, ['0', '10']);
  assert.equal(client.deleted.flat().length, 252);
  assert.ok(client.deleted.every(keys => keys.length <= 100));
});
