import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
test('DB initialization explicitly blocks an unverified hybrid cutover flag',()=>{
 const init=source.slice(source.indexOf('public async initialize('),source.indexOf('public async initialize(')+1250);
 assert.match(init,/CD_HYBRID_CUTOVER_ENABLED/);
 assert.match(init,/HYBRID_CUTOVER_NOT_READY/);
 assert.ok(init.indexOf('CD_HYBRID_CUTOVER_ENABLED')<init.indexOf('initializeMigratedFirestore()'));
});
