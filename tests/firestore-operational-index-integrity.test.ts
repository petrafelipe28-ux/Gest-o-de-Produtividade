import {test} from 'node:test';
import assert from 'node:assert/strict';
import {caixaAliases} from '../server/caixaLookupIndex.ts';
import {validateOperationalIndexSnapshot} from '../server/firestoreOperationalIndexIntegrity.ts';
const rows=[{id:'a',caixa:'CX-101',pedido:'PED-201'},{id:'b',caixa:'CX-102',pedido:'PED-202'}];
const index=rows.flatMap(row=>[...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)])].map(id=>({id,ownerId:row.id})));
test('indice autoritativo corresponde exatamente aos lancamentos',()=>{
 assert.doesNotThrow(()=>validateOperationalIndexSnapshot(rows,index));
});
test('indice rejeita ausencia, duplicacao e proprietario incorreto',()=>{
 assert.throws(()=>validateOperationalIndexSnapshot(rows,index.slice(1)),/FIRESTORE_OPERATIONAL_CORRUPT_INDEX/);
 assert.throws(()=>validateOperationalIndexSnapshot(rows,[...index,index[0]]),/FIRESTORE_OPERATIONAL_CORRUPT_INDEX/);
 assert.throws(()=>validateOperationalIndexSnapshot(rows,[{...index[0],ownerId:'b'},...index.slice(1)]),/FIRESTORE_OPERATIONAL_CORRUPT_INDEX/);
});
test('indice rejeita colisao de aliases entre lancamentos',()=>{
 assert.throws(()=>validateOperationalIndexSnapshot([{id:'a',caixa:'CX-101',pedido:''},{id:'b',caixa:'BOX-101',pedido:''}],[]),/FIRESTORE_OPERATIONAL_ALIAS_COLLISION/);
});
