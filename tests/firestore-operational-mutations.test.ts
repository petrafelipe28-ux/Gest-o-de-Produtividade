import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createOperationalMutationService} from '../server/firestoreOperationalMutations.ts';

function fixture(){
 const state=new Map<string,{revision:number;rows:unknown[]}>();
 const storage={
  async read(collection:string){return structuredClone(state.get(collection)??null);},
  async compareAndSwap(collection:string,revision:number,next:{revision:number;rows:unknown[]}){
   if((state.get(collection)?.revision??0)!==revision)return false;
   state.set(collection,structuredClone(next));return true;
  }
 };
 const repository=createOperationalRepository(storage);
 return {repository,service:createOperationalMutationService(repository)};
}
test('inserir corrigir e excluir lancamentos com revisoes estritas',async()=>{
 const {repository,service}=fixture();
 await service.insert('lancamentos',{id:'l1',quantidade:1},0);
 await service.correct('lancamentos','l1',{quantidade:2},1);
 assert.deepEqual((await repository.load('lancamentos')).rows,[{id:'l1',quantidade:2}]);
 await assert.rejects(service.correct('lancamentos','l1',{quantidade:3},1),/FIRESTORE_OPERATIONAL_CONFLICT/);
 await service.remove('lancamentos','l1',2);
 assert.deepEqual((await repository.load('lancamentos')).rows,[]);
});
test('nao permite ids duplicados, renomear id ou mutar livro de confirmacoes',async()=>{
 const {repository,service}=fixture();
 await service.insert('lancamentos',{id:'l1'},0);
 await assert.rejects(service.insert('lancamentos',{id:'l1'},1),/FIRESTORE_OPERATIONAL_DUPLICATE_ID/);
 await assert.rejects(service.correct('lancamentos','l1',{id:'l2'},1),/FIRESTORE_OPERATIONAL_INVALID_CORRECTION/);
 await assert.rejects(service.insert('confirmacoes_lancamentos',{id:'x'},0),/FIRESTORE_OPERATIONAL_MUTATION_NOT_ALLOWED/);
 await assert.rejects(service.remove('lancamentos','missing',1),/FIRESTORE_OPERATIONAL_NOT_FOUND/);
 assert.deepEqual((await repository.load('lancamentos')).rows,[{id:'l1'}]);
});
