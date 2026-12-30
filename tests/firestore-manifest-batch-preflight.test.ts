import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stageManifestBatch,type ManifestBatchStore} from '../server/firestoreOperationalManifest.ts';

test('stale collection prevents all immutable page writes in a manifest batch',async()=>{
 let writes=0,publishes=0;
 const store:ManifestBatchStore={
  async readManifest(collection){return collection==='caixas_base'?{
   schema:2,revision:2,generation:'00000000-0000-4000-8000-000000000001',rowCount:0,pages:[]
  }:null},
  async readPage(){return null},
  async stagePage(){writes++},
  async publishManifest(){publishes++;return true},
  async publishManifests(){publishes++;return true}
 };
 await assert.rejects(stageManifestBatch(store,[
  {collection:'caixas_base',expectedRevision:1,rows:[{id:'box1'}]},
  {collection:'lancamentos',expectedRevision:0,rows:[{id:'launch1'}]}
 ]),{code:'FIRESTORE_MANIFEST_CONFLICT'});
 assert.equal(writes,0);
 assert.equal(publishes,0);
});
test('fresh batch stages and publishes both manifests',async()=>{
 let writes=0,publishes=0;
 const store:ManifestBatchStore={
  async readManifest(){return null},
  async readPage(){return null},
  async stagePage(){writes++},
  async publishManifest(){throw Error('unexpected single publish')},
  async publishManifests(changes){publishes++;assert.equal(changes.length,2);return true}
 };
 assert.equal(await stageManifestBatch(store,[
  {collection:'caixas_base',expectedRevision:0,rows:[{id:'box1'}]},
  {collection:'lancamentos',expectedRevision:0,rows:[{id:'launch1'}]}
 ]),true);
 assert.equal(writes,2);
 assert.equal(publishes,1);
});
