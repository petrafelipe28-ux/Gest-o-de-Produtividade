import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const db=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
test('getSupervisores não injeta conta administrativa padrão no Firestore-only',()=>{
 assert.match(db,/if\(firebasePrimaryTarget\(\) \|\| firestoreOnlyRequested\(\)\)\{if\(!this\.data\.supervisores\.length\)throw/);
});
test('reset da conta padrão é proibido no Firestore-only',()=>{
 assert.match(db,/resetSupervisoresToOnlyFelipe\(\)[\s\S]*?if \(firestoreOnlyRequested\(\)\) throw Object\.assign\(Error\('FIRESTORE_ONLY_DEFAULT_ADMIN_FORBIDDEN'\)/);
});
