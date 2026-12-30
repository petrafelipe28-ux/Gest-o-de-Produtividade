import test from 'node:test';
import assert from 'node:assert/strict';
import {stageManifestBatch,createManifestRepository} from '../server/firestoreOperationalManifest.ts';
function fixture(){
 const manifests=new Map(),pages=new Map();let writes=0;
 const store={
  async readManifest(c){return manifests.get(c)??null},
  async readPage(c,id){return pages.get(`${c}/${id}`)??null},
  async stagePage(c,id,rows){writes++;pages.set(`${c}/${id}`,rows)},
  async publishManifests(changes){
   if(changes.some(c=>(manifests.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
   for(const c of changes)manifests.set(c.collection,c.next);
   return true;
  },
  async publishManifest(c,r,next){return this.publishManifests([{collection:c,expectedRevision:r,next}])}
 };
 return {store,manifests,get writes(){return writes}};
}
test('publishes two manifests atomically with intact pages',async()=>{
 const f=fixture();const rows=Array.from({length:240},(_,i)=>({id:i,text:'é'.repeat(2500)}));
 assert.equal(await stageManifestBatch(f.store,[{collection:'lancamentos',expectedRevision:0,rows},{collection:'tempos_operacao',expectedRevision:0,rows:[{id:1}]}]),true);
 assert.deepEqual((await createManifestRepository(f.store).load('lancamentos')).rows,rows);
 assert.equal(f.manifests.get('tempos_operacao').revision,1);
});
test('stale revision never publishes a partial batch',async()=>{
 const f=fixture();await stageManifestBatch(f.store,[{collection:'lancamentos',expectedRevision:0,rows:[{id:1}]},{collection:'tempos_operacao',expectedRevision:0,rows:[{id:2}]}]);
 assert.equal(await stageManifestBatch(f.store,[{collection:'lancamentos',expectedRevision:1,rows:[{id:3}]},{collection:'tempos_operacao',expectedRevision:0,rows:[{id:4}]}]),false);
 assert.deepEqual((await createManifestRepository(f.store).load('lancamentos')).rows,[{id:1}]);
});
test('invalid batch is rejected before staging pages',async()=>{
 const f=fixture();await assert.rejects(stageManifestBatch(f.store,[{collection:'lancamentos',expectedRevision:0,rows:[{id:1}]},{collection:'lancamentos',expectedRevision:0,rows:[{id:2}]}]),/INVALID_BATCH/);
 assert.equal(f.writes,0);
});
