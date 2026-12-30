import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createOperationalRemovalService} from '../server/firestoreOperationalRemoval.ts';
function fixture(){
 let snapshot:{revision:number;rows:Record<string,unknown>[]}={revision:0,rows:[]};
 const repo=createOperationalRepository({
  async read(){return structuredClone(snapshot.revision?snapshot:null);},
  async compareAndSwap(_collection,expected,next){
   if(snapshot.revision!==expected)return false;
   snapshot=structuredClone(next as typeof snapshot);return true;
  }
 });
 return {repo,remove:createOperationalRemovalService(repo).remove};
}
test('retirada administrativa remove somente os ids autorizados em um CAS',async()=>{
 const {repo,remove}=fixture();
 await repo.replace('lancamentos',0,[{id:'a',separador_id:'itallo'},{id:'b',separador_id:'itallo'},{id:'c',separador_id:'outro'}]);
 const result=await remove({ids:['a','b'],operatorId:'itallo',expectedRevision:1});
 assert.equal(result.revision,2);
 assert.equal(result.removed.length,2);
 assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'c',separador_id:'outro'}]);
});
test('retirada falha integralmente em divergencia de operador, ids ou revisao',async()=>{
 const {repo,remove}=fixture();
 await repo.replace('lancamentos',0,[{id:'a',separador_id:'itallo'},{id:'b',separador_id:'outro'}]);
 const input={ids:['a','b'],operatorId:'itallo',expectedRevision:1};
 await assert.rejects(remove(input),/FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED/);
 await assert.rejects(remove({...input,ids:['a'],expectedRevision:0}),/FIRESTORE_OPERATIONAL_CONFLICT/);
 await assert.rejects(remove({...input,ids:['a','a']}),/FIRESTORE_OPERATIONAL_INVALID_REMOVAL/);
 assert.equal((await repo.load('lancamentos')).revision,1);
});
