import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
const source = stripTypeScriptTypes(readFileSync('src/utils/pendingConfirmation.ts', 'utf8').replaceAll('export ', ''));
function load(storage = new Map()) {
  let counter = 0;
  const context = vm.createContext({ localStorage: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key)
  }, sessionStorage: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key)
  }, crypto: { randomUUID: () => `test-confirmation-${++counter}` } });
  vm.runInContext(source, context);
  return vm.runInContext('({pendingConfirmationId, completeConfirmation})', context);
}
test('same failed attempt retains ID, including after reload; success clears it', () => {
  const storage = new Map(), api = load(storage), payload = {caixa:'1'};
  const id = api.pendingConfirmationId('single', payload);
  assert.equal(api.pendingConfirmationId('single', payload), id);
  assert.equal(load(storage).pendingConfirmationId('single', payload), id);
  api.completeConfirmation('single', id);
  assert.equal(storage.size, 0);
  assert.notEqual(api.pendingConfirmationId('single', payload), id);
});
test('changed batch gets a new ID and late completion cannot clear newer attempt', () => {
  const api = load();
  const first = api.pendingConfirmationId('batch', [{caixa:'1'}]);
  const second = api.pendingConfirmationId('batch', [{caixa:'2'}]);
  assert.notEqual(first, second);
  api.completeConfirmation('batch', first);
  assert.equal(api.pendingConfirmationId('batch', [{caixa:'2'}]), second);
});

test('account IDs isolate persistent receipts and closing a tab retains the same attempt', () => {
 const storage = new Map(), api=load(storage), payload=[{caixa:'1'}];
 const a=api.pendingConfirmationId('batch',payload,'one');
 const b=api.pendingConfirmationId('batch',payload,'two');
 assert.notEqual(a,b);
 assert.equal(load(storage).pendingConfirmationId('batch',payload,'one'),a);
 api.completeConfirmation('batch',a,'two');
 assert.equal(api.pendingConfirmationId('batch',payload,'two'),b);
 api.completeConfirmation('batch',a,'one');
 assert.equal(storage.size,1);
});
