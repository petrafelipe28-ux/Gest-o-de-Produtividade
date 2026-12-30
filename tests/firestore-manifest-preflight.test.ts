import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createManifestRepository,type ManifestStore} from '../server/firestoreOperationalManifest.ts';

test('stale manifest CAS rejects before allocating immutable pages',async()=>{
 let staged=0,published=0;
 const store:ManifestStore={
  async readManifest(){return {schema:2,revision:2,generation:'00000000-0000-4000-8000-000000000001',
   rowCount:0,pages:[]}},
  async readPage(){return []},
  async stagePage(){staged++},
  async publishManifest(){published++;return false}
 };
 const repo=createManifestRepository(store);
 await assert.rejects(repo.replace('caixas_base',1,[{id:'stale'}]),{code:'FIRESTORE_MANIFEST_CONFLICT'});
 assert.equal(staged,0);
 assert.equal(published,0);
});
test('first manifest write still stages pages and publishes',async()=>{
 let current:any=null,staged=0;
 const store:ManifestStore={
  async readManifest(){return current},
  async readPage(){return []},
  async stagePage(){staged++},
  async publishManifest(_collection,expected,next){
   if((current?.revision??0)!==expected)return false;
   current=next;return true;
  }
 };
 const repo=createManifestRepository(store);
 const result=await repo.replace('caixas_base',0,[{id:'one',caixa:'CX1',pedido:'P1',itens:1}]);
 assert.equal(result.revision,1);
 assert.equal(staged,1);
 assert.equal(current.revision,1);
});
