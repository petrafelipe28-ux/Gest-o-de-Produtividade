import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compileSharePointDraft} from '../scripts/cd-migration-sharepoint-plan.mjs';
const pending='sharepoint:pedidos:outbox:v1',ack='sharepoint:pedidos:ack:v1',at='2026-12-21T12:00:00Z';
const body={tipo_evento:'LANCAMENTO_EXPEDICAO',operacao:'UPSERT',pedido:'123',caixa:'1',colaborador:'teste',itens:2,data:'2026-12-21',hora:'09:00:00',timestamp:at,supervisor:'teste',observacao:''};
const chave=createHash('sha256').update(JSON.stringify(body)).digest('hex'),event={...body,chave_evento:chave};
const source=(p,a)=>({hashes:{[pending]:{entries:p},[ack]:{entries:a}}});
test('preserves pending and ack while holding even an already acknowledged event',()=>{
 const draft=compileSharePointDraft(source([['123',JSON.stringify(event)]],[['123',chave]]),at);
 assert.deepEqual(draft.summary,{pending:1,acks:1,pendingMatchingAck:1,held:1});assert.equal(draft.dispatchAuthorized,false);
 assert.equal(draft.records.find(r=>r.collection==='_sharepoint_outbox').data.status,'permanent');
 assert.equal(draft.records.find(r=>r.collection==='_sharepoint_ack').data.chave_evento,chave);
});
test('rejects missing hashes, changed event, malformed ack and duplicate fields',()=>{
 assert.throws(()=>compileSharePointDraft({},at),/source_state_unverified/);
 assert.throws(()=>compileSharePointDraft(source([['123',JSON.stringify({...event,itens:3})]],[]),at),/hash_invalid/);
 assert.throws(()=>compileSharePointDraft(source([], [['123','bad']]),at),/ack_invalid/);
 assert.throws(()=>compileSharePointDraft(source([['123',JSON.stringify(event)],['123',JSON.stringify(event)]],[]),at),/source_invalid/);
});
