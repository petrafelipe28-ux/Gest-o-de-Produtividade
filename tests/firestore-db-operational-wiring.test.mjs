import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const fresh=source.slice(source.indexOf('private async initializeFreshFirestore()'),source.indexOf('private async initializeMigratedFirestore()'));
test('fresh startup requires verified operational recovery before publishing RAM state',()=>{
 assert.match(fresh,/createOperationalRepository\(createFirestoreOperationalStorage\(client\)\)/);
 assert.match(fresh,/await readStableOperationalBootstrap\(operational\)/);
 assert.ok(fresh.indexOf('await readStableOperationalBootstrap(operational)')<fresh.indexOf('this.data=fresh'));
 assert.ok(fresh.indexOf('reconcileBootstrapBoxes(')<fresh.indexOf('this.data=fresh'));
 assert.ok(fresh.indexOf('this.freshOperationalRevisions=recoveredRevisions')<fresh.indexOf('this.data=fresh'));
});
test('fresh startup uses recovered box count, never a fabricated zero',()=>{
 assert.match(fresh,/cloudCaixasTotal=this\.data\.caixas_base\.length/);
 assert.match(fresh,/snapshotCount:this\.data\.caixas_base\.length/);
});

test('candidate cannot be published to RAM without durable operational boxes',()=>{
 assert.match(fresh,/FIRESTORE_BOX_CANDIDATE_NOT_COMMITTED_TO_OPERATIONAL/);
 assert.ok(fresh.indexOf('FIRESTORE_BOX_CANDIDATE_NOT_COMMITTED_TO_OPERATIONAL')<fresh.indexOf('this.data=fresh'));
 assert.ok(fresh.indexOf('FIRESTORE_BOX_CANDIDATE_NOT_COMMITTED_TO_OPERATIONAL')<fresh.indexOf('this.freshOperationalRevisions=recoveredRevisions'));
});
