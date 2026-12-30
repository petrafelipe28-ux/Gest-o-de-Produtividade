import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createOperationalTransferService} from '../server/firestoreOperationalTransfer.ts';
function fixture(){
 let snapshot:{revision:number;rows:Record<string,unknown>[]}={revision:0,rows:[]};
 const repo=createOperationalRepository({
  async read(){return structuredClone(snapshot.revision?snapshot:null);},
  async compareAndSwap(_collection,expected,next){
   if(snapshot.revision!==expected)return false;
   snapshot=structuredClone(next as typeof snapshot);return true;
  }
 });
 return {repo,transfer:createOperationalTransferService(repo).transfer};
}
test('transfere lote inteiro em uma unica revisao',async()=>{
 const {repo,transfer}=fixture();
 await repo.replace('lancamentos',0,[{id:'l1',separador_id:'origem'},{id:'l2',separador_id:'origem'},{id:'l3',separador_id:'outro'}]);
 await transfer({ids:['l1','l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1});
 assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l1',separador_id:'destino'},{id:'l2',separador_id:'destino'},{id:'l3',separador_id:'outro'}]);
});
test('nao grava parcialmente quando origem, id ou revisao divergem',async()=>{
 const {repo,transfer}=fixture();
 await repo.replace('lancamentos',0,[{id:'l1',separador_id:'origem'},{id:'l2',separador_id:'outro'}]);
 const input={ids:['l1','l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1};
 await assert.rejects(transfer(input),/FIRESTORE_OPERATIONAL_TRANSFER_PRECONDITION_FAILED/);
 await assert.rejects(transfer({...input,ids:['l1'],expectedRevision:0}),/FIRESTORE_OPERATIONAL_CONFLICT/);
 await assert.rejects(transfer({...input,ids:['l1','l1']}),/FIRESTORE_OPERATIONAL_INVALID_TRANSFER/);
 assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l1',separador_id:'origem'},{id:'l2',separador_id:'outro'}]);
});

test('duas transferencias concorrentes com mesma revisao nao sobrescrevem dados',async()=>{
 const {repo,transfer}=fixture();
 await repo.replace('lancamentos',0,[{id:'l1',separador_id:'origem'},{id:'l2',separador_id:'origem'}]);
 const results=await Promise.allSettled([
  transfer({ids:['l1'],fromOperatorId:'origem',toOperatorId:'destino-a',expectedRevision:1}),
  transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino-b',expectedRevision:1})
 ]);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
 assert.equal(results.filter(result=>result.status==='rejected').length,1);
 const snapshot=await repo.load('lancamentos');
 assert.equal(snapshot.revision,2);
 assert.equal(snapshot.rows.filter((row:any)=>row.separador_id==='origem').length,1);
});
