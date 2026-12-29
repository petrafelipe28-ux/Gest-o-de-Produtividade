import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
test('single edit loads authoritative snapshots without automatically retrying a conflict',()=>{
 const section=source.split('public updateLancamento(')[1].split('private prepareLancamentoEdit(')[0];
 assert.match(section,/runFreshEditWrite\(operation\)/);
 assert.match(section,/const current = this\.data\.lancamentos\.find/);
 assert.match(section,/const conflict = this\.data\.lancamentos\.some/);
});
test('bulk edit does not automatically overwrite a concurrent edit',()=>{
 const section=source.split('public bulkUpdateLancamentos(')[1].split('public resetToSeeds(')[0];
 assert.match(section,/runFreshEditWrite\(operation\)/);
 assert.match(section,/this\.data\.lancamentos\.filter/);
});
test('fresh edits CAS the entire lancamentos snapshot before updating memory',()=>{
 const section=source.split('private async commitLancamentoEdits(')[1].split('public async deleteLancamento(')[0];
 assert.match(section,/commitFreshLaunchEdits\(repository/);
 assert.ok(section.indexOf('commitFreshLaunchEdits(repository')<section.indexOf('this.data.lancamentos=next.lancamentos.rows'));
 assert.match(section,/this\.freshOperationalRevisions\.set\('separadores',next\.separadores\.revision\)/);
});
