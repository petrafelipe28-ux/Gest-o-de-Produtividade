import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {auditAdministrativeReceiptCompatibility} from '../server/firestoreAdministrativeReceiptPreflight.ts';

test('confirmBatch grava proveniencia verificavel e rejeita resposta sem origem',async()=>{
 const data=new Map<string,{revision:number;rows:any[]}>();
 const storage={
  async read(name:string){return structuredClone(data.get(name)||{revision:0,rows:[]});},
  async compareAndSwapBatch(changes:any[]){
   if(changes.some(c=>(data.get(c.collection)?.revision||0)!==c.expectedRevision))return false;
   for(const c of changes)data.set(c.collection,structuredClone(c.next));
   return true;
  }
 };
 const repo=createOperationalRepository(storage as never);
 const row={id:'l1',caixa:'CX-1',pedido:'PED-1',separador_id:'op'};
 const base={id:'receipt_1234567890123',fingerprint:'a'.repeat(64),lancamentos:[row],
  tempos:[],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0}};
 await assert.rejects(repo.confirmBatch({...base,response:{lancamento:row}}),
  /FIRESTORE_OPERATIONAL_CONFIRMATION_PROVENANCE_REQUIRED/);
 assert.equal((await repo.load('confirmacoes_lancamentos')).revision,0);
 await repo.confirmBatch({...base,response:{lancamentos:[row],totalInserted:1}});
 const snapshot=await repo.load('confirmacoes_lancamentos');
 assert.equal(snapshot.revision,1);
 assert.deepEqual((snapshot.rows[0] as any).rows,[row]);
 assert.equal(auditAdministrativeReceiptCompatibility(snapshot.rows).compatible,true);
});
