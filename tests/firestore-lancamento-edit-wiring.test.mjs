import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
test('single edit retries from authoritative snapshot after CAS conflict',()=>{
 const section=source.split('public updateLancamento(')[1].split('private prepareLancamentoEdit(')[0];
 assert.match(section,/runFreshConfirmationWrite\(operation\)/);
 assert.match(section,/const current = this\.data\.lancamentos\.find/);
 assert.match(section,/const conflict = this\.data\.lancamentos\.some/);
});
test('bulk edit uses fresh retry and recalculates edits after conflict',()=>{
 const section=source.split('public bulkUpdateLancamentos(')[1].split('public resetToSeeds(')[0];
 assert.match(section,/runFreshConfirmationWrite\(operation\)/);
 assert.match(section,/this\.data\.lancamentos\.filter/);
});
test('fresh edits CAS the entire lancamentos snapshot before updating memory',()=>{
 const section=source.split('private async commitLancamentoEdits(')[1].split('public async deleteLancamento(')[0];
 assert.match(section,/createOperationalRepository\(createFirestoreOperationalStorage\(db\)\)\.replace\('lancamentos',expected,nextRows\)/);
 assert.ok(section.indexOf(".replace('lancamentos',expected,nextRows)")<section.indexOf('this.data.lancamentos=nextRows'));
 assert.match(section,/this\.freshOperationalRevisions\.set\('lancamentos',next\.revision\)/);
});
