import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
const source=readFileSync(new URL('../server/caixasConfirmedChanges.ts',import.meta.url),'utf8');
const api=vm.runInNewContext(stripTypeScriptTypes(source).replaceAll('export ','')+'\n({mergeConfirmedCaixas,persistConfirmedCaixas})', {Map,JSON,Date,Number,Error,String});
const box=(code,items=1,at='2026-10-26T10:00:00.000Z')=>({id:'cx_'+code,caixa:code,itens:items,updatedAt:at});
const encode=(item,code=item?.caixa,at=item?.updatedAt)=>JSON.stringify({code,at,item});
test('reinício combina caixas novas e alteradas sem duplicar códigos',()=>{
 const result=api.mergeConfirmedCaixas([box('A')],[encode(box('A',4)),encode(box('B',9))]);
 assert.equal(result.length,2);assert.equal(result.find(x=>x.caixa==='A').itens,4);
});
test('exclusão persiste e snapshot mais recente prevalece sobre alteração antiga',()=>{
 assert.equal(api.mergeConfirmedCaixas([box('A')],[encode(null,'A','2026-10-26T11:00:00Z')]).length,0);
 const result=api.mergeConfirmedCaixas([box('A',7,'2026-10-26T12:00:00Z')],[encode(box('A',1))]);
 assert.equal(result[0].itens,7);
});
test('cache legado ausente ainda recupera caixas novas pelo registro persistente',()=>{
 assert.equal(api.mergeConfirmedCaixas([],[encode(box('B'))])[0].caixa,'B');
});
test('falha e confirmação parcial são propagadas; lotes são limitados',async()=>{
 await assert.rejects(api.persistConfirmedCaixas(null,[box('A')]),/pendente/);
 await assert.rejects(api.persistConfirmedCaixas({eval:async()=>0},[box('A')]),/não confirmou/);
 const calls=[];
 await api.persistConfirmedCaixas({eval:async(script,count,key,payload)=>{const batch=JSON.parse(payload);calls.push(batch);return batch.length;}},Array.from({length:205},(_,i)=>box(String(i))));
 assert.deepEqual(calls.map(x=>x.length),[100,100,5]);
});
test('registro corrompido não é aplicado silenciosamente',()=>{
 assert.throws(()=>api.mergeConfirmedCaixas([],[encode({id:'x',caixa:'A'},'B','2026-10-26')]),/inválido/);
});
