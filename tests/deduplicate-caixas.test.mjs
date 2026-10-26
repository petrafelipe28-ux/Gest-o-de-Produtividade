import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditRawBackup } from '../scripts/deduplicate-caixas.mjs';
const box = (id, itens, updatedAt) => ({id,caixa:' abc ',pedido:'P',itens,updatedAt});
test('mantém registro mais recente e preserva auditoria completa', () => {
 const r=auditRawBackup({documents:[box('old',1,'2026-10-20'),box('new',4,'2026-10-26'),{id:'_meta_info'}]});
 assert.equal(r.items[0].id,'new'); assert.equal(r.discarded[0].discardedId,'old');
 assert.equal(r.summary.rawCount,r.summary.uniqueCount+r.summary.duplicateCount+r.summary.metadataCount);
 assert.equal(r.summary.publicationReady,false);
});
test('rejeita snapshot desduplicado e ID repetido',()=>{
 assert.throws(()=>auditRawBackup([box('x',1)]),/snapshot/);
 assert.throws(()=>auditRawBackup({caixas_base:[]}),/ausente/);
 assert.throws(()=>auditRawBackup({documents:[box('x',1),box('x',2)]}),/repetido/);
});
test('não inventa escolha segura sem datas ou diante de empate divergente',()=>{
 for(const docs of [[box('a',1),box('b',2)], [box('a',1,'2026-10-26'),box('b',2,'2026-10-26')]]) {
 assert.equal(auditRawBackup({documents:docs}).summary.conflictCount,1);
 }
});
test('aceita backup REST preservando ID oficial e updateTime',()=>{
 const r=auditRawBackup({firestore_documents:[{name:'projects/p/databases/d/documents/caixas_base/id1',updateTime:'2026-10-26T10:00:00Z',fields:{caixa:{stringValue:'C1'},itens:{integerValue:'4'}}}]});
 assert.equal(r.items[0].id,'id1');assert.equal(r.items[0].itens,4);
});
