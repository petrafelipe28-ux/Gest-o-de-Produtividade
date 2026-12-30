import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPagedBoxesStorage} from '../server/firestorePagedBoxes.ts';
import type {OperationalStorage} from '../server/firestoreOperationalRepository.ts';
import type {ManifestStore} from '../server/firestoreOperationalManifest.ts';

test('legacy box authority prevents unrelated operational and outbox batches',async()=>{
 let writes=0;
 const legacy:OperationalStorage={
  async read(collection){return collection==='caixas_base'?{revision:1,rows:[{id:'legacy'}]}:null},
  async compareAndSwap(){writes++;return true},
  async compareAndSwapBatch(){writes++;return true},
  async compareAndSwapBatchWithOutbox(){writes++;return true}
 };
 const manifest:ManifestStore={
  async readManifest(){return null},
  async readPage(){return null},
  async stagePage(){throw Error('unexpected staging')},
  async publishManifest(){throw Error('unexpected publication')}
 };
 const adapter=createPagedBoxesStorage(legacy,manifest);
 const changes=[{collection:'lancamentos' as const,expectedRevision:0,next:{revision:1,rows:[]}}];
 await assert.rejects(adapter.compareAndSwapBatch!(changes),/FIRESTORE_BOX_MANIFEST_LEGACY_PRESENT/);
 await assert.rejects(adapter.compareAndSwapBatchWithOutbox!(changes,[]),/FIRESTORE_BOX_MANIFEST_LEGACY_PRESENT/);
 assert.equal(writes,0);
});
test('clean manifest authority delegates non-box batch writes',async()=>{
 let writes=0;
 const legacy:OperationalStorage={
  async read(){return null},
  async compareAndSwap(){return true},
  async compareAndSwapBatch(){writes++;return true},
  async compareAndSwapBatchWithOutbox(){writes++;return true}
 };
 const manifest:ManifestStore={
  async readManifest(){return null},async readPage(){return null},
  async stagePage(){},async publishManifest(){return true}
 };
 const adapter=createPagedBoxesStorage(legacy,manifest);
 const changes=[{collection:'lancamentos' as const,expectedRevision:0,next:{revision:1,rows:[]}}];
 assert.equal(await adapter.compareAndSwapBatch!(changes),true);
 assert.equal(await adapter.compareAndSwapBatchWithOutbox!(changes,[]),true);
 assert.equal(writes,2);
});
