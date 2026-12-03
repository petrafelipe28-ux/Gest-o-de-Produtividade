import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCaixasPendentes, combinarCaixasPendentes } from '../server/caixasImportacaoPendente.ts';
const row = { caixa:'123', pedido:'456', itens:3, data_captacao:'2026-12-01T15:00:00.000Z' };
test('normaliza registros e elimina repetições idênticas', () => {
  const items = parseCaixasPendentes(JSON.stringify([row,row]));
  assert.equal(items.length,1);
  assert.equal(items[0].id,'cx_123');
  assert.equal(items[0].itens,3);
});
test('rejeita lote inválido ou conflitante integralmente', () => {
  assert.throws(() => parseCaixasPendentes(JSON.stringify([row,{...row,itens:0}])));
  assert.throws(() => parseCaixasPendentes(JSON.stringify([row,{...row,itens:4}])));
});
test('preserva dados oficiais e mantém os pendentes separados', () => {
  const pending = parseCaixasPendentes(JSON.stringify([row,{...row,caixa:'789'}]));
  const official = [{...pending[0],itens:99}];
  const combined = combinarCaixasPendentes(official,pending);
  assert.equal(combined.length,2);
  assert.equal(combined[0].itens,99);
  assert.equal(official.length,1);
  assert.deepEqual(parseCaixasPendentes(null),[]);
});
