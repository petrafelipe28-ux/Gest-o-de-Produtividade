import test from 'node:test';
import assert from 'node:assert/strict';
import {createManifestAwareStorage,manifestActivationRequested} from '../server/firestoreManifestActivation.ts';
const fixture=()=>{
 const old=new Map(),manifests=new Map(),pages=new Map();
 const legacy={
  async read(c){return old.get(c)??null},
  async compareAndSwap(c,r,next){if((old.get(c)?.revision??0)!==r)return false;old.set(c,next);return true},
  async compareAndSwapBatch(changes){for(const c of changes)old.set(c.collection,c.next);return true}
 };
 const store={
  async readManifest(c){return manifests.get(c)??null},
  async readPage(c,id){return pages.get(c+'/'+id)??null},
  async stagePage(c,id,rows){pages.set(c+'/'+id,rows)},
  async publishManifest(c,r,next){if((manifests.get(c)?.revision??0)!==r)return false;manifests.set(c,next);return true}
 };
 return {old,manifests,legacy,storage:createManifestAwareStorage(legacy,store,true)};
};
test('opt-in only in strict fresh emulator configuration',()=>{
 assert.equal(manifestActivationRequested({}),false);
 assert.throws(()=>manifestActivationRequested({FIRESTORE_MANIFEST_V2_SEPARADORES:'true'}),/REQUIRES_EMULATOR/);
 assert.equal(manifestActivationRequested({FIRESTORE_MANIFEST_V2_SEPARADORES:'true',FIRESTORE_ONLY:'true',FIREBASE_PROJECT_ID:'demo-cd-validation',FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082'}),true);
});
test('separadores uses manifest, other collections remain v1',async()=>{
 const f=fixture();const rows=Array.from({length:160},(_,i)=>({id:i,text:'ç'.repeat(2200)}));
 assert.equal(await f.storage.compareAndSwap('separadores',0,{revision:1,rows}),true);
 assert.deepEqual((await f.storage.read('separadores')).rows,rows);
 assert.equal(f.old.has('separadores'),false);
 assert.equal(await f.storage.compareAndSwap('caixas_base',0,{revision:1,rows:[{id:1}]}),true);
 assert.equal(f.old.has('caixas_base'),true);
});
test('stale revisions are rejected',async()=>{
 const f=fixture();await f.storage.compareAndSwap('separadores',0,{revision:1,rows:[{id:1}]});
 assert.equal(await f.storage.compareAndSwap('separadores',0,{revision:1,rows:[{id:2}]}),false);
 assert.deepEqual((await f.storage.read('separadores')).rows,[{id:1}]);
});
test('mixed v1 data fails closed for reads and writes',async()=>{
 const f=fixture();f.old.set('separadores',{revision:1,rows:[{id:1}]});
 await assert.rejects(f.storage.read('separadores'),/LEGACY_DATA_PRESENT/);
 await assert.rejects(f.storage.compareAndSwap('separadores',0,{revision:1,rows:[]}),/LEGACY_DATA_PRESENT/);
});
test('mixed-format batch is rejected before any mutation',async()=>{
 const f=fixture();await assert.rejects(f.storage.compareAndSwapBatch([{collection:'separadores',expectedRevision:0,next:{revision:1,rows:[]}},{collection:'caixas_base',expectedRevision:0,next:{revision:1,rows:[]}}]),/BATCH_NOT_SUPPORTED/);
 assert.equal(f.old.size,0);
});
test('confirmation manifest mode requires explicit separadores flag',()=>{
 assert.throws(()=>manifestActivationRequested({FIRESTORE_MANIFEST_V2_CONFIRMATIONS:'true',FIRESTORE_ONLY:'true',FIREBASE_PROJECT_ID:'demo-cd-validation',FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082'}),/REQUIRES_SEPARADORES/);
});
test('confirmation trio publishes atomically and supports large partitioned snapshots',async()=>{
 const f=fixture();
 const pages=new Map();
 const store={
  async readManifest(c){return f.manifests.get(c)??null},
  async readPage(c,id){return pages.get(c+'/'+id)??null},
  async stagePage(c,id,rows){pages.set(c+'/'+id,rows)},
  async publishManifest(c,r,next){if((f.manifests.get(c)?.revision??0)!==r)return false;f.manifests.set(c,next);return true},
  async publishManifests(changes){
   if(changes.some(c=>(f.manifests.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
   for(const c of changes)f.manifests.set(c.collection,c.next);
   return true;
  }
 };
 const storage=createManifestAwareStorage(f.legacy,store,true,true);
 const rows=Array.from({length:450},(_,i)=>({id:i,text:'á'.repeat(1200)}));
 const trio=['lancamentos','tempos_operacao','confirmacoes_lancamentos'];
 const batch=trio.map(collection=>({collection,expectedRevision:0,next:{revision:1,rows}}));
 assert.equal(await storage.compareAndSwapBatch(batch),true);
 for(const collection of trio){assert.deepEqual((await storage.read(collection)).rows,rows);assert.equal(f.old.has(collection),false)}
 assert.equal(await storage.compareAndSwapBatch(batch),false);
 for(const collection of trio)assert.equal((await storage.read(collection)).revision,1);
 await assert.rejects(storage.compareAndSwapBatch([...batch.slice(0,2),{collection:'caixas_base',expectedRevision:0,next:{revision:1,rows:[]}}]),/BATCH_NOT_SUPPORTED/);
});
test('confirmation manifest rejects legacy receipt data before staging pages',async()=>{
 const f=fixture();f.old.set('confirmacoes_lancamentos',{revision:1,rows:[]});
 const storage=createManifestAwareStorage(f.legacy,{readManifest:async()=>null,readPage:async()=>null,stagePage:async()=>{throw Error('SHOULD_NOT_STAGE')},publishManifest:async()=>false,publishManifests:async()=>false},true,true);
 await assert.rejects(storage.compareAndSwapBatch(['lancamentos','tempos_operacao','confirmacoes_lancamentos'].map(collection=>({collection,expectedRevision:0,next:{revision:1,rows:[]}}))),/LEGACY_DATA_PRESENT/);
});
test('reset manifest opt-in requires confirmation mode',()=>{
 assert.throws(()=>manifestActivationRequested({FIRESTORE_MANIFEST_V2_RESETS:'true',FIRESTORE_ONLY:'true',FIREBASE_PROJECT_ID:'demo-cd-validation',FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082'}),/RESETS_REQUIRE_CONFIRMATIONS/);
 assert.throws(()=>createManifestAwareStorage({}, {}, true,false,true),/RESETS_REQUIRE_CONFIRMATIONS/);
});
test('reset including roster commits atomically and incomplete workflow fails closed',async()=>{
 const f=fixture(),pages=new Map();
 const store={
  async readManifest(c){return f.manifests.get(c)??null},
  async readPage(c,id){return pages.get(c+'/'+id)??null},
  async stagePage(c,id,rows){pages.set(c+'/'+id,rows)},
  async publishManifest(c,r,next){if((f.manifests.get(c)?.revision??0)!==r)return false;f.manifests.set(c,next);return true},
  async publishManifests(changes){if(changes.some(c=>(f.manifests.get(c.collection)?.revision??0)!==c.expectedRevision))return false;for(const c of changes)f.manifests.set(c.collection,c.next);return true}
 };
 const storage=createManifestAwareStorage(f.legacy,store,true,true,true);
 const names=['tempos_operacao','reinicios_produtividade','estados_atividade','separadores'];
 const batch=names.map(collection=>({collection,expectedRevision:0,next:{revision:1,rows:[{id:collection}]}}));
 assert.equal(await storage.compareAndSwapBatch(batch),true);
 for(const collection of names)assert.deepEqual((await storage.read(collection)).rows,[{id:collection}]);
 assert.equal(await storage.compareAndSwapBatch(batch),false);
 await assert.rejects(storage.compareAndSwapBatch(batch.slice(0,2)),/BATCH_NOT_SUPPORTED/);
 await assert.rejects(storage.compareAndSwapBatch([...batch.slice(0,2),{collection:'caixas_base',expectedRevision:0,next:{revision:1,rows:[]}}]),/BATCH_NOT_SUPPORTED/);
});
test('edit manifest batch validates both revisions atomically',async()=>{
 const f=fixture(),pages=new Map();
 const store={
  async readManifest(c){return f.manifests.get(c)??null},
  async readPage(c,id){return pages.get(c+'/'+id)??null},
  async stagePage(c,id,rows){pages.set(c+'/'+id,rows)},
  async publishManifest(c,r,next){if((f.manifests.get(c)?.revision??0)!==r)return false;f.manifests.set(c,next);return true},
  async publishManifests(changes){if(changes.some(c=>(f.manifests.get(c.collection)?.revision??0)!==c.expectedRevision))return false;for(const c of changes)f.manifests.set(c.collection,c.next);return true}
 };
 const storage=createManifestAwareStorage(f.legacy,store,true,true);
 const batch=['lancamentos','separadores'].map(collection=>({collection,expectedRevision:0,next:{revision:1,rows:[{id:collection}]}}));
 assert.equal(await storage.compareAndSwapBatch(batch),true);
 assert.equal(await storage.compareAndSwap('separadores',1,{revision:2,rows:[{id:'changed'}]}),true);
 const stale=batch.map(c=>({...c,expectedRevision:1,next:{revision:2,rows:[{id:'edit'}]}}));
 assert.equal(await storage.compareAndSwapBatch(stale),false);
 assert.deepEqual((await storage.read('lancamentos')).rows,[{id:'lancamentos'}]);
 assert.deepEqual((await storage.read('separadores')).rows,[{id:'changed'}]);
});
test('confirmation mode rejects incomplete manifest batches',async()=>{
 const f=fixture();
 const storage=createManifestAwareStorage(f.legacy,{readManifest:async()=>null,readPage:async()=>null,stagePage:async()=>{throw Error('SHOULD_NOT_STAGE')},publishManifest:async()=>false,publishManifests:async()=>false},true,true);
 await assert.rejects(storage.compareAndSwapBatch(['lancamentos','tempos_operacao'].map(collection=>({collection,expectedRevision:0,next:{revision:1,rows:[]}}))),/BATCH_NOT_SUPPORTED/);
});
