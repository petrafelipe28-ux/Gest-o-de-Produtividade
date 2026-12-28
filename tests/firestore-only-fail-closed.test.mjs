import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
function section(start,end){const a=source.indexOf(start);const b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return source.slice(a,b);}
test('Firestore-only does not treat local Excel as operational persistence',()=>{
 const body=section('private persist() {','private manualExcelPromise');
 assert.match(body,/if \(firestoreOnlyRequested\(\)\) return;/);
 assert.ok(body.indexOf('firestoreOnlyRequested()')<body.indexOf('scheduleExcelWorkbookUpdate()'));
});
test('Unmigrated launch mutations fail closed before touching Redis',()=>{
 const body=section('private runLancamentosWrite<T>','/** Confirm actual picking');
 assert.match(body,/FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED/);
 assert.ok(body.indexOf('firestoreOnlyRequested()')<body.indexOf('lancamentosWriteTail.then'));
});
test('Startup safety guard remains in server',()=>{
 const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
 assert.match(server,/assertFirestoreOnlyStartupSafe\(\)/);
});
