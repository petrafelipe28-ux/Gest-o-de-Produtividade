import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareBackupInventory } from '../scripts/compare-backup-inventory.mjs';

test('inventory counts potential local-only IDs without revealing values or assuming missing collections are empty', () => {
  const local = { produtos:[{id:'local-only'},{id:'both'},{id:'both'},{}], lancamentos:[{id:'unverified'}] };
  const reference = { produtos:[['both',{}]], caixas_base:[] };
  const report = compareBackupInventory(local, reference);
  assert.deepEqual(report.produtos, { local:2, referencia:1, semIdLocal:1, semIdReferencia:0,
    idsRepetidosLocal:1, idsRepetidosReferencia:0, ausentesNaReferencia:1 });
  assert.equal(report.lancamentos.ausentesNaReferencia, null);
  assert.equal(report.caixas_base.ausentesNaReferencia, null);
  assert.doesNotMatch(JSON.stringify(report), /local-only|both|unverified/);
});
