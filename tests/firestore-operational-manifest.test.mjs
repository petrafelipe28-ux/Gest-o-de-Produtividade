import test from 'node:test';
import assert from 'node:assert/strict';
import {createManifestRepository} from '../server/firestoreOperationalManifest.ts';
function fixture(){
 const manifests=new Map(),pages=new Map();
 const store={
  async readManifest(c){return structuredClone(manifests.get(c)??null)},
  async readPage(c,id){return structuredClone(pages.get(`${c}/${id}`)??null)},
  async stagePage(c,id,rows){pages.set(`${c}/${id}`,structuredClone(rows))},
  async publishManifest(c,expected,next){if((manifests.get(c)?.revision??0)!==expected)return false;manifests.set(c,structuredClone(next));return true}
 };
 return {store,manifests,pages,repo:createManifestRepository(store)};
}
test('writes and recovers multiple immutable pages',async()=>{
 const {repo,manifests}=fixture();const rows=Array.from({length:150},(_,i)=>({id:i,payload:'ç'.repeat(2200)}));
 await repo.replace('lancamentos',0,rows);
 assert.ok(manifests.get('lancamentos').pages.length>1);
 assert.deepEqual((await repo.load('lancamentos')).rows,rows);
});
test('rejects stale concurrent writer without overwriting winner',async()=>{
 const {repo}=fixture();await repo.replace('lancamentos',0,[{id:1}]);
 await assert.rejects(repo.replace('lancamentos',0,[{id:2}]),/MANIFEST_CONFLICT/);
 assert.deepEqual((await repo.load('lancamentos')).rows,[{id:1}]);
});
test('detects tampered page',async()=>{
 const {repo,manifests,pages}=fixture();await repo.replace('lancamentos',0,[{id:1}]);
 const id=manifests.get('lancamentos').pages[0].id;pages.set(`lancamentos/${id}`,[{id:9}]);
 await assert.rejects(repo.load('lancamentos'),/PAGE_CORRUPT/);
});
test('detects manifest change during page reads',async()=>{
 const {repo,store,manifests}=fixture();await repo.replace('lancamentos',0,[{id:1}]);
 const original=store.readPage;store.readPage=async(...args)=>{const result=await original(...args);manifests.get('lancamentos').revision++;return result};
 await assert.rejects(repo.load('lancamentos'),/MANIFEST_CONFLICT/);
});
test('failed publish leaves only orphan staged pages',async()=>{
 const {repo,store,manifests,pages}=fixture();store.publishManifest=async()=>false;
 await assert.rejects(repo.replace('lancamentos',0,[{id:1}]),/MANIFEST_CONFLICT/);
 assert.equal(manifests.size,0);assert.equal(pages.size,1);
 assert.deepEqual(await repo.load('lancamentos'),{revision:0,rows:[]});
});
test('empty snapshot publishes manifest with zero pages',async()=>{
 const {repo,manifests}=fixture();await repo.replace('lancamentos',0,[]);
 assert.equal(manifests.get('lancamentos').pages.length,0);
 assert.deepEqual(await repo.load('lancamentos'),{revision:1,rows:[]});
});
