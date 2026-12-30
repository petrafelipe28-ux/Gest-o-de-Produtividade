import test from 'node:test';
import assert from 'node:assert/strict';
import {collectOldManifestPages} from '../server/firestoreManifestGarbageCollector.ts';
const a='11111111-1111-4111-8111-111111111111_0';
const b='22222222-2222-4222-8222-222222222222_0';
const c='33333333-3333-4333-8333-333333333333_0';
function fixture(){
 const deleted=[];
 const store={readManifest:async()=>({schema:2,pages:[{id:a}]}),listPageInventory:async()=>[
  {id:a,createdAtMs:100},{id:b,createdAtMs:100},{id:c,createdAtMs:null}],
  deletePage:async(_,id)=>deleted.push(id)};
 return {store,deleted};
}
const fence={store:{verify:async()=>true},token:'owned'};
const opts={collection:'lancamentos',nowMs:200_000_000,minAgeMs:86_400_000};
test('audit defaults to dry-run and preserves active and undated legacy pages',async()=>{
 const {store,deleted}=fixture();const r=await collectOldManifestPages(store,opts);
 assert.deepEqual(r.candidates.map(x=>x.id),[b]);assert.equal(r.retained,2);assert.deepEqual(deleted,[]);
});
test('refuses deletion without global quiescence',async()=>{
 const {store}=fixture();await assert.rejects(collectOldManifestPages(store,{...opts,dryRun:false}),/GLOBAL_QUIESCENCE/);
});
test('deletes only old unreferenced pages with explicit quiescence',async()=>{
 const {store,deleted}=fixture();const r=await collectOldManifestPages(store,{...opts,dryRun:false,globallyQuiescent:true,maintenanceFence:fence});
 assert.deepEqual(deleted,[b]);assert.deepEqual(r.deleted,[b]);
});
test('aborts if manifest changes during inventory scan',async()=>{
 const {store,deleted}=fixture();let calls=0;
 store.readManifest=async()=>({schema:2,pages:[{id:++calls===1?a:b}]});
 await assert.rejects(collectOldManifestPages(store,{...opts,dryRun:false,globallyQuiescent:true,maintenanceFence:fence}),/MANIFEST_CHANGED/);
 assert.deepEqual(deleted,[]);
});
test('rejects inventory duplicates and too-short retention',async()=>{
 const {store}=fixture();await assert.rejects(collectOldManifestPages(store,{...opts,minAgeMs:10}),/INVALID_OPTIONS/);
 store.listPageInventory=async()=>[{id:b,createdAtMs:1},{id:b,createdAtMs:1}];
 await assert.rejects(collectOldManifestPages(store,opts),/INVALID_INVENTORY/);
});

test('rejects destructive collection without verified distributed fence',async()=>{
 const {store,deleted}=fixture();
 await assert.rejects(collectOldManifestPages(store,{...opts,dryRun:false,globallyQuiescent:true}),/MAINTENANCE_FENCE/);
 assert.deepEqual(deleted,[]);
});
test('stops deletion if fence is lost between candidate deletes',async()=>{
 const {store,deleted}=fixture();let checks=0;
 store.listPageInventory=async()=>[{id:b,createdAtMs:1},{id:'44444444-4444-4444-8444-444444444444_0',createdAtMs:1}];
 const maintenanceFence={store:{verify:async()=>++checks<=2},token:'owned'};
 await assert.rejects(collectOldManifestPages(store,{...opts,dryRun:false,globallyQuiescent:true,maintenanceFence}),/FENCE_LOST/);
 assert.deepEqual(deleted,[b]);
});
