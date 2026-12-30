import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const section=source.split('private async refreshFreshConfirmationSnapshots')[1].split('public addLancamento')[0];
test('conflict recovery reloads all three authoritative snapshots before publication',()=>{
 assert.match(section,/Promise\.all\(names\.map\(name=>repository\.load\(name\)\)\)/);
 assert.match(section,/this\.data\.lancamentos=snapshots\[0\]\.rows/);
 assert.match(section,/this\.data\.tempos_operacao=snapshots\[1\]\.rows/);
 assert.match(section,/this\.launchIndex\.invalidate\(\)/);
});
test('retries the full entry point at most twice after CAS conflict only',()=>{
 assert.match(section,/attempt<3/);
 assert.match(section,/try\{return await operation\(\);\}/);
 assert.match(section,/code\?\:\s*string/);
 assert.match(section,/FIRESTORE_OPERATIONAL_CONFLICT/);
 assert.match(section,/await this\.refreshFreshConfirmationSnapshots\(\)/);
});
