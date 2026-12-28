import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const between=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
test('fresh caixa snapshot uses revision-checked repository',()=>{
 const section=between('private async commitFreshCaixas(', 'private async performUpsertCaixa(');
 assert.match(section,/freshOperationalRevisions\.get\('caixas_base'\)/);
 assert.match(section,/\.replace\('caixas_base',expected,clean\)/);
});
test('four caixa mutations stage durable fresh snapshots before RAM updates',()=>{
 for(const [start,end] of [
 ['private async performUpsertCaixa(','private async performBulkUpsertCaixas('],
 ['private async performBulkUpsertCaixas(','private async performDeleteCaixa('],
 ['private async performDeleteCaixa(','private async performClearAllCaixas('],
 ['private async performClearAllCaixas(','// --- Lancamentos ---']]){
  const section=between(start,end);
  assert.match(section,/if\(firestoreOnlyRequested\(\)\)/);
  assert.match(section,/await this\.commitFreshCaixas\(/);
  assert.ok(section.indexOf('await this.commitFreshCaixas(')<section.indexOf('this.data.caixas_base ='),'commit must precede RAM publish');
 }
});
test('fresh caixa refresh does not consult legacy documents',()=>{
 const section=between('public async ensureCaixasAtualizadas(', 'private caixaLookupIndex');
 assert.match(section,/if \(firestoreOnlyRequested\(\)\)/);
 assert.match(section,/return; \/\/ The fresh operational snapshot/);
});
