import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile('server.ts', 'utf8');
const start = source.indexOf("app.post('/api/bipar'");
const end = source.indexOf('// ROTA 2:', start);
const code = (await transform(`export function install(app, biparProduto) {${source.slice(start, end)}}`, { loader: 'ts', format: 'esm' })).code;
const { install } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

async function call(persist) {
  let handler;
  install({ post: (_, fn) => { handler = fn; } }, persist);
  const res = { status(n) { this.code = n; return this; }, json(data) { this.data = data; } };
  await handler({ authenticatedUser: { name: 'Operador autenticado' }, body: {
    codigo: ' test ', validade: '2026-12-01', operador: 'não confiável'
  } }, res);
  return res;
}

test('Firestore failure cannot become local-only success', async () => {
  const res = await call(async () => { throw Error('synthetic offline'); });
  assert.equal(res.code, 503);
});

test('individual product uses the authenticated operator and canonical ID', async () => {
  const res = await call(async item => {
    assert.deepEqual(item, { codigo: 'test', validade: '2026-12-01', operador: 'Operador autenticado' });
    return { ...item, id: 'canonical-id', criadoEm: '2026-11-13T00:00:00Z' };
  });
  assert.equal(res.code, 201);
  assert.equal(res.data.id, 'canonical-id');
});
