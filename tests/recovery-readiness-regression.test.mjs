import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { build } from 'esbuild';

const result = await build({ entryPoints: ['server/startup.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const { OperationalRecoveryGate } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));

function makeMiddleware(gate, db) {
  const source = readFileSync('server.ts', 'utf8');
  const anchor = source.indexOf('// Block ALL data/auth routes during startup');
  const start = source.indexOf('app.use((req,res,next)=>{', anchor);
  const end = source.indexOf('\n});', start);
  assert.ok(anchor >= 0 && start > anchor && end > start);
  let middleware;
  vm.runInNewContext(source.slice(start, end + 4), {
    app: { use: fn => { middleware = fn; } }, recoveryGate: gate, db,
    recoveryPortalReady: () => false, recoveryRoute: () => false,
  });
  return middleware;
}
function request(middleware, path) {
  let next = false, status = 200, body;
  const res = { setHeader() {}, status(code) { status = code; return this; }, json(value) { body = value; return this; }, type() { return this; }, send(value) { body = value; return this; } };
  middleware({ method: 'GET', path }, res, () => { next = true; });
  return { next, status, body };
}

test('perda de prontidão após inicialização bloqueia GETs e possibilita nova recuperação', async () => {
  const gate = new OperationalRecoveryGate();
  let dataReady = true;
  const middleware = makeMiddleware(gate, { hasRecoveredOperationalData: () => dataReady });
  assert.equal(await gate.attempt(async () => true), true);
  assert.equal(request(middleware, '/api/ranking').next, true);
  dataReady = false;
  const blocked = request(middleware, '/api/ranking');
  assert.equal(blocked.next, false);
  assert.equal(blocked.status, 503);
  assert.equal(gate.ready(), false);
  assert.equal(request(middleware, '/api/ready').status, 503);
  assert.equal(await gate.attempt(async () => false), false);
  assert.equal(request(middleware, '/api/ranking').status, 503);
  dataReady = true;
  assert.equal(await gate.attempt(async () => true), true);
  assert.equal(request(middleware, '/api/ranking').next, true);
});
