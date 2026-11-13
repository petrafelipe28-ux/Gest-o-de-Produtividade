import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile('server.ts', 'utf8');
const start = source.indexOf("app.get('/api/produtos'");
const end = source.indexOf('// ROTA 4:', start);
const code = (await transform(`export function install(app, listarProdutos, alterarProdutoFirestore) {${source.slice(start, end)}}`, { loader: 'ts', format: 'esm' })).code;
const { install } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

function fixture(list, mutate) {
  const routes = {};
  const app = Object.fromEntries(['get', 'put', 'delete'].map(method => [method, (_, handler) => { routes[method] = handler; }]));
  install(app, list, mutate);
  return async (method, overrides = {}) => {
    const response = { code: 200, status(n) { this.code = n; return this; }, json(body) { this.body = body; } };
    await routes[method]({ query: {}, params: { id: 'p1' }, authenticatedUser: { id: 'actor-1' }, ...overrides }, response);
    return response;
  };
}

test('listagem retorna 503 em falha e lista vazia apenas em consulta confirmada', async () => {
  assert.deepEqual((await fixture(async () => [])('get')).body, []);
  const error = await fixture(async () => { throw Error('detail not for client'); })('get');
  assert.equal(error.code, 503);
  assert.doesNotMatch(error.body.erro, /detail not for client/);
});

test('edição usa campos válidos e autor da sessão; rejeita caminhos inválidos', async () => {
  let writes = 0;
  const call = fixture(null, async (id, actor, patch) => {
    writes++;
    assert.deepEqual([id, actor, patch], ['p1', 'actor-1', { status: 'ativo' }]);
    return { id, ...patch };
  });
  assert.equal((await call('put', { body: { status: ' ativo ', actorId: 'client' } })).code, 200);
  assert.equal((await call('put', { body: { status: 1 } })).code, 400);
  assert.equal((await call('delete', { params: { id: 'a/b' } })).code, 400);
  assert.equal(writes, 1);
});

test('exclusão diferencia ausência confirmada de commit não confirmado', async () => {
  assert.equal((await fixture(null, async () => null)('delete')).code, 404);
  assert.equal((await fixture(null, async () => { throw Error('commit failed'); })('delete')).code, 503);
});
