import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';

test('single scan wires a durable multi-row provenance field before commit',()=>{
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 assert.match(source,/const receiptResponse=\(response&&typeof response==='object'/);
 assert.match(source,/\? \{\.\.\.response,lancamentos:rows\}/);
 assert.match(source,/response:receiptResponse,\s*outboxEvents\s*\}\);/);
});

test('single scan normalized response survives durable confirmation and replay',async()=>{
 const docs=new Map();
 const storage={
  read:async name=>structuredClone(docs.get(name)??null),
  compareAndSwapBatch:async changes=>{
   if(changes.some(change=>(docs.get(change.collection)?.revision||0)!==change.expectedRevision))return false;
   for(const change of changes)docs.set(change.collection,structuredClone(change.next));
   return true;
  }
 };
 const repo=createOperationalRepository(storage);
 const launch={id:'scan_one',caixa:'1234567890',pedido:'987654321',itens:4,separador_id:'sep_1',data:'2026-12-29T10:00:00Z'};
 const identity={id:'single_confirm_001',fingerprint:'f'.repeat(64)};
 const response={lancamento:launch,isDuplicateWarning:false,previousLaunchCount:0};
 const normalized={...response,lancamentos:[launch]};
 const request={...identity,lancamentos:[launch],tempos:[],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0},response:normalized};
 const saved=await repo.confirmBatch(request);
 assert.equal(saved.replayed,false);
 assert.deepEqual(saved.response,normalized);
 const replay=await repo.confirmBatch(request);
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.response,normalized);
 const receipts=await repo.load('confirmacoes_lancamentos');
 assert.deepEqual(receipts.rows[0].rows,[launch]);
});
