import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnosePicking} from '../scripts/diagnosticar-ranking-0912.mjs';
test('diagnóstico local mostra somente agregados e não altera o JSON',async()=>{
 const input={lancamentos:[{id:'PRIVATE-ID',data:'2026-12-09T12:00:00Z',caixa:'PRIVATE-BOX',pedido:'PRIVATE-ORDER',separador_id:'1',separador_nome:'GABRIEL SOUZA',itens:0,pedidoPendente:true,pickingSemHorario:true}],separadores:[{id:'1',nome:'GABRIEL SOUZA',ativo:true}],supervisores:[{email:'PRIVATE-EMAIL',passwordHash:'PRIVATE-HASH',passwordSalt:'PRIVATE-SALT'}]};
 const before=JSON.stringify(input),result=await diagnosePicking(input),printed=JSON.stringify(result);
 assert.equal(result.registrosDoDia,1);assert.equal(result.colaboradores.find(r=>r.colaborador==='GABRIEL SOUZA').provisorios,1);
 assert.ok(!printed.includes('PRIVATE-'));assert.equal(JSON.stringify(input),before);
 assert.equal(result.coincideComControle,false);
});
test('diagnóstico recusa arquivo sem lançamentos e separadores',async()=>{
 await assert.rejects(diagnosePicking({}),/invalid/);
});
