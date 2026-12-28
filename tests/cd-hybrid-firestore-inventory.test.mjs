import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {summarize}=createRequire(import.meta.url)('../scripts/cd-hybrid-firestore-inventory.cjs');

test('bounded inventory emits counts, never credential field values',()=>{
 const rows=[{document:{fields:{passwordHash:{stringValue:'do-not-print-hash'},passwordSalt:{stringValue:'do-not-print-salt'}}}},{document:{fields:{passwordHash:{stringValue:''}}}}];
 const result=summarize('supervisores',rows);
 assert.deepEqual(result,{sample:2,complete:true,nonemptyHash:1,nonemptySalt:1,credentialsVerified:false});
 assert.doesNotMatch(JSON.stringify(result),/do-not-print/);
});
test('a full sample cannot be represented as a complete collection',()=>{
 assert.deepEqual(summarize('lancamentos',Array.from({length:20},()=>({document:{}}))),{sample:20,complete:false});
});
