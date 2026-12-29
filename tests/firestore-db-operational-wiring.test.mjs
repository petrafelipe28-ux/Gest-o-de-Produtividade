import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const fresh=source.slice(source.indexOf('private async initializeFreshFirestore()'),source.indexOf('private async initializeMigratedFirestore()'));
test('fresh startup reads all six operational snapshots before publishing RAM state',()=>{
 assert.match(fresh,/createOperationalRepository\(createFirestoreOperationalStorage\(client\)\)/);
 assert.match(fresh,/Promise\.all\(OPERATIONAL_COLLECTIONS\.map/);
 assert.match(fresh,/operational\.loadRequired\(name\)/);
 assert.ok(fresh.indexOf('await Promise.all')<fresh.indexOf('this.data=fresh'));
});
test('fresh startup uses recovered box count, never a fabricated zero',()=>{
 assert.match(fresh,/cloudCaixasTotal=this\.data\.caixas_base\.length/);
 assert.match(fresh,/snapshotCount:this\.data\.caixas_base\.length/);
});
