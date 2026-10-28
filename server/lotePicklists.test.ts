import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumirLotesConfirmados } from './lotePicklists';
import type { Lancamento } from '../src/types';

const registro = (grupo: string | undefined, itens: number, segundo = 0, separador = 'a'): Lancamento => ({
  id: Math.random().toString(), caixa: Math.random().toString(), pedido: 'pedido',
  separador_id: separador, separador_nome: separador, itens, autor: 'teste', autor_email: '',
  data: '2026-10-26T13:00:00Z', createdAt: '2026-10-26T13:00:00Z',
  loteConfirmacaoId: grupo, loteConfirmadoEm: grupo ? new Date(Date.UTC(2026, 9, 26, 13, 0, segundo)).toISOString() : undefined
});
test('usa somente o mesmo grupo e preserva os anteriores', () => {
  const r = resumirLotesConfirmados([registro('a', 148), registro('a', 12), registro('b', 92, 1), registro('b', 18, 1)]);
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].maiorItens, r[0].menorItens], [92, 18]);
  assert.deepEqual([r[1].maiorItens, r[1].menorItens], [148, 12]);
});
test('não presume grupo para dados antigos', () => {
  assert.deepEqual(resumirLotesConfirmados([registro(undefined, 100)]), []);
});
test('separa colaboradores mesmo quando a confirmação é compartilhada', () => {
  const r = resumirLotesConfirmados([registro('a', 148), registro('a', 12, 0, 'b')]);
  assert.equal(r.length, 2);
  assert.ok(r.every(g => g.quantidadePicklists === 1 && g.maiorItens === g.menorItens));
});
test('picklist única é simultaneamente maior e menor', () => {
  const [r] = resumirLotesConfirmados([registro('a', 4)]);
  assert.deepEqual([r.maiorItens, r.menorItens, r.quantidadePicklists], [4, 4, 1]);
});
test('quantidade inválida não produz extremo enganoso', () => {
  for (const n of [NaN, Infinity, 0, -1]) {
    const [r] = resumirLotesConfirmados([registro('a', n), registro('a', 9)]);
    assert.equal(r.maiorItens, null);
    assert.equal(r.menorItens, null);
  }
});

