import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deduplicateKeepingMostRecent, getDocTimestamp } from '../scripts/consolidate_caixas.ts';

test('getDocTimestamp extrai corretamente timestamps ISO e datas', () => {
  const doc1 = { caixa: 'CX1', updatedAt: '2026-10-26T14:00:00.000Z' };
  const doc2 = { caixa: 'CX2', data_captacao: '2026-10-25T10:00:00.000Z' };
  const doc3 = { caixa: 'CX3', criadoEm: '2026-10-24T08:00:00.000Z' };
  const doc4 = { caixa: 'CX4' };

  assert.equal(getDocTimestamp(doc1), new Date('2026-10-26T14:00:00.000Z').getTime());
  assert.equal(getDocTimestamp(doc2), new Date('2026-10-25T10:00:00.000Z').getTime());
  assert.equal(getDocTimestamp(doc3), new Date('2026-10-24T08:00:00.000Z').getTime());
  assert.equal(getDocTimestamp(doc4), 0);
});

test('deduplicateKeepingMostRecent preserva a ocorrência mais recente e descarta a anterior', () => {
  const rawDocs = [
    {
      id: 'doc_antigo',
      caixa: '1636881211',
      pedido: 'PED_ANTIGO',
      itens: 5,
      updatedAt: '2026-09-15T10:00:00.000Z'
    },
    {
      id: 'doc_novo',
      caixa: '1636881211',
      pedido: 'PED_NOVO_ATUALIZADO',
      itens: 12,
      updatedAt: '2026-10-26T12:00:00.000Z'
    },
    {
      id: 'doc_unico',
      caixa: '1636889999',
      pedido: 'PED_UNICO',
      itens: 3,
      updatedAt: '2026-10-20T08:00:00.000Z'
    }
  ];

  const result = deduplicateKeepingMostRecent(rawDocs);

  assert.equal(result.summary.totalRaw, 3);
  assert.equal(result.summary.totalUnique, 2);
  assert.equal(result.summary.totalDiscarded, 1);

  // O registro mantido para a caixa 1636881211 deve ser doc_novo
  const keptBox = result.uniqueBoxes.find(b => b.caixa === '1636881211');
  assert.ok(keptBox);
  assert.equal(keptBox.id, 'doc_novo');
  assert.equal(keptBox.pedido, 'PED_NOVO_ATUALIZADO');
  assert.equal(keptBox.itens, 12);

  // O registro descartado deve ser doc_antigo
  assert.equal(result.discardedRecords.length, 1);
  const disc = result.discardedRecords[0];
  assert.equal(disc.caixa, '1636881211');
  assert.equal(disc.discardedId, 'doc_antigo');
  assert.equal(disc.discardedPedido, 'PED_ANTIGO');
  assert.equal(disc.keptId, 'doc_novo');
  assert.ok(disc.reason.includes('Substituído por ocorrência mais recente'));
});

test('deduplicateKeepingMostRecent lida com múltiplos duplicados', () => {
  const rawDocs = [
    { id: 'v1', caixa: 'ABC', updatedAt: '2026-01-01T00:00:00Z', pedido: 'P1' },
    { id: 'v2', caixa: 'ABC', updatedAt: '2026-02-01T00:00:00Z', pedido: 'P2' },
    { id: 'v3', caixa: 'ABC', updatedAt: '2026-03-01T00:00:00Z', pedido: 'P3' }
  ];

  const result = deduplicateKeepingMostRecent(rawDocs);
  assert.equal(result.uniqueBoxes.length, 1);
  assert.equal(result.uniqueBoxes[0].id, 'v3');
  assert.equal(result.discardedRecords.length, 2);
  assert.deepEqual(result.discardedRecords.map(d => d.discardedId), ['v2', 'v1']);
});
