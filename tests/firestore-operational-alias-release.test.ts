import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareOperationalAliasRelease} from '../server/firestoreOperationalAliasRelease.ts';

test('aliases da retirada: libera somente os da linha selecionada',()=>{
 const rows=[{id:'a',caixa:'CX-123',pedido:'PED-456'},{id:'b',caixa:'CX-789',pedido:'PED-999'}];
 const released=prepareOperationalAliasRelease(rows,['a']);
 assert.ok(released.some(item=>item.alias==='prefix:123'&&item.ownerId==='a'));
 assert.ok(released.every(item=>item.ownerId==='a'));
});
test('aliases da retirada: falha fechado se alias e compartilhado',()=>{
 const rows=[{id:'a',caixa:'CX-123',pedido:''},{id:'b',caixa:'BOX-123',pedido:''}];
 assert.throws(()=>prepareOperationalAliasRelease(rows,['a']),/FIRESTORE_OPERATIONAL_ALIAS_COLLISION/);
});
test('aliases da retirada: rejeita IDs ausentes, repetidos e linhas corrompidas',()=>{
 const rows=[{id:'a',caixa:'CX-123',pedido:''}];
 assert.throws(()=>prepareOperationalAliasRelease(rows,['b']),/FIRESTORE_OPERATIONAL_ALIAS_MISSING_ROW/);
 assert.throws(()=>prepareOperationalAliasRelease(rows,['a','a']),/FIRESTORE_OPERATIONAL_INVALID_ALIAS_RELEASE/);
 assert.throws(()=>prepareOperationalAliasRelease([...rows,...rows],['a']),/FIRESTORE_OPERATIONAL_CORRUPT_ALIAS_SOURCE/);
});
