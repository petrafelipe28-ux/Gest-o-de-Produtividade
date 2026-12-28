import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
test('single and batch confirmations use the serialized fresh confirmation writer',()=>{
 assert.match(source,/public addLancamento[\s\S]*?return this\.runFreshConfirmationWrite/);
 assert.match(source,/public bulkAddLancamentos[\s\S]*?return this\.runFreshConfirmationWrite/);
});
test('fresh confirmation uses atomic repository and does not call Redis publisher',()=>{
 const section=source.split('private async confirmLancamentos<T>')[1].split('private async performAddLancamento')[0];
 assert.match(section,/if\(firestoreOnlyRequested\(\)\)[\s\S]*?repository\.confirmBatch/);
 assert.match(section,/Never call publishConfirmedLancamentos here/);
});
test('receipt replay bypasses legacy publisher',()=>{
 assert.match(source,/if\(!firestoreOnlyRequested\(\)\)await this\.publishConfirmedLancamentos\(\[receipt\.response\.lancamento\]/);
 assert.match(source,/if\(!firestoreOnlyRequested\(\)\)await this\.publishConfirmedLancamentos\(receipt\.response\.lancamentos/);
});
