import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
for(const [name,marker] of [['create','performAddSeparador'],['update','performUpdateSeparador'],['bulk','performBulkUpsertSeparadores'],['delete','performDeleteSeparador']]){
 test(`Firestore-only ${name} uses operational CAS before RAM publication`,()=>{
  const start=source.indexOf(`private async ${marker}(`);
  assert.ok(start>=0);
  const next=source.indexOf('\n  private async ',start+1);
  const section=source.slice(start,next<0?undefined:next);
  assert.match(section,/firestoreOnlyRequested\(\).*?commitFreshSeparadores\(/s);
 });
}
test('recovered operational revision is stored for CAS',()=>{
 assert.match(source,/recoveredRevisions\.set\(name,snapshot\.revision\)/);
 assert.match(source,/this\.freshOperationalRevisions=recoveredRevisions/);
 assert.match(source,/\.replace\('separadores',expected,rows\)/);
});
