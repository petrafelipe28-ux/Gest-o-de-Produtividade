import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const code = (await build({ entryPoints: ['server/ranking.ts'], bundle: true, platform: 'node', format: 'esm', write: false })).outputFiles[0].text;
const { calculateRanking } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const separadores = [
  { id: 'active', nome: 'Ativo', ativo: true },
  { id: 'inactive', nome: 'Inativo', ativo: false },
];
const rows = [
  { id: 'old', separador_id: 'active', separador_nome: 'Ativo', data: '2026-12-20T12:00:00Z', caixa: '1', pedido: 'A', itens: 3 },
  { id: 'new', separador_id: 'active', separador_nome: 'Ativo', data: '2026-12-21T12:00:00Z', caixa: '2', pedido: 'B', itens: 4 },
  { id: 'inactive', separador_id: 'inactive', separador_nome: 'Inativo', data: '2026-12-21T12:00:00Z', caixa: '3', pedido: 'C', itens: 100 },
  { id: 'unknown', separador_id: 'unknown', separador_nome: 'Desconhecido', data: '2026-12-21T12:00:00Z', caixa: '4', pedido: '', pedidoPendente: true, itens: 0 },
];
const period = { startDate: '2026-12-20T00:00:00Z', endDate: '2026-12-21T23:59:59Z' };

test('filtro de ativos aplica-se aos lançamentos, totais, provisórios e normalização', () => {
  const result = calculateRanking(rows, separadores, { ...period, onlyActive: true });
  assert.deepEqual(result.items.map(item => item.separador_id), ['active']);
  assert.deepEqual([result.totalItens, result.totalItensConfirmados, result.totalPedidos, result.totalCaixas, result.pedidosProvisorios, result.maxItens], [7, 7, 2, 2, 0, 7]);
  assert.deepEqual(result.items[0].lancamentos_ids, ['old', 'new']);
  assert.equal(result.items[0].score, 1);
});

test('sem filtro, histórico de inativos e operadores desconhecidos continua visível', () => {
  const result = calculateRanking(rows, separadores, period);
  assert.deepEqual(new Set(result.items.map(item => item.separador_id)), new Set(['active', 'inactive', 'unknown']));
  assert.deepEqual([result.totalItens, result.totalPedidos, result.totalCaixas, result.pedidosProvisorios], [107, 4, 4, 1]);
});

test('filtro de datas é aplicado também aos registros do operador ativo', () => {
  const result = calculateRanking(rows, separadores, { startDate: '2026-12-21T00:00:00Z', endDate: period.endDate, onlyActive: true });
  assert.deepEqual([result.totalItens, result.totalPedidos, result.totalCaixas], [4, 1, 1]);
  assert.deepEqual(result.items[0].lancamentos_ids, ['new']);
});
