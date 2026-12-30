import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPagedBoxesStorage,pagedBoxesEmulatorRequested,pagedBoxesProductionRequested} from '../server/firestorePagedBoxes.ts';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
function fixture(){
 const legacyDocs=new Map<string,any>(),manifests=new Map<string,any>(),pages=new Map<string,any>();
 let writes=0;
 const legacy={
  async read(c:string){return legacyDocs.get(c)??null},
  async compareAndSwap(c:string,r:number,next:any){
   if((legacyDocs.get(c)?.revision??0)!==r)return false;
   legacyDocs.set(c,next);return true;
  },
  async compareAndSwapBatch(changes:any[]){for(const c of changes)legacyDocs.set(c.collection,c.next);return true},
  async compareAndSwapBatchWithOutbox(){return true}
 };
 const store={
  async readManifest(c:string){return manifests.get(c)??null},
  async readPage(c:string,id:string){return pages.get(c+'/'+id)??null},
  async stagePage(c:string,id:string,rows:any[]){writes++;pages.set(c+'/'+id,structuredClone(rows));},
  async deletePage(c:string,id:string){pages.delete(c+'/'+id)},
  async publishManifest(c:string,r:number,next:any){
   if((manifests.get(c)?.revision??0)!==r)return false;
   manifests.set(c,next);return true;
  }
 };
 const storage=createPagedBoxesStorage(legacy,store);
 return {repo:createOperationalRepository(storage),storage,legacyDocs,manifests,pages,getWrites:()=>writes};
}
test('isolated emulator flag cannot be enabled in production',()=>{
 assert.equal(pagedBoxesEmulatorRequested({}),false);
 assert.throws(()=>pagedBoxesEmulatorRequested({FIRESTORE_PAGED_BOXES_EMULATOR:'true',FIRESTORE_ONLY:'true',
  FIREBASE_PROJECT_ID:'cd-produtividade'}),/REQUIRES_ISOLATED_EMULATOR/);
 assert.equal(pagedBoxesEmulatorRequested({FIRESTORE_PAGED_BOXES_EMULATOR:'true',
  FIRESTORE_ONLY:'true',FIREBASE_PROJECT_ID:'demo-cd-validation',
  FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082'}),true);
});
test('writes and re-reads 42,143 rows over more than twenty immutable pages',async()=>{
 const f=fixture();
 const rows=Array.from({length:42143},(_,i)=>({id:'box_'+i,caixa:'CX_'+i,
  pedido:'PED_'+i,itens:1,payload:'x'.repeat(340)}));
 const one=await f.repo.replace('caixas_base',0,rows);
 assert.equal(one.revision,1);
 assert.ok(f.getWrites()>20);
 assert.deepEqual(await f.repo.loadRequired('caixas_base'),one);
 const changed=[...rows];changed[0]={...changed[0],itens:2};
 const two=await f.repo.replace('caixas_base',1,changed);
 assert.equal(two.revision,2);
 assert.deepEqual((await f.repo.loadRequired('caixas_base')).rows[0],changed[0]);
 assert.equal(f.legacyDocs.has('caixas_base'),false);
});
test('stale CAS is rejected and legacy operational box doc fences the manifest',async()=>{
 const f=fixture();
 await f.repo.replace('caixas_base',0,[{id:'A'}]);
 await assert.rejects(f.repo.replace('caixas_base',0,[{id:'B'}]),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
 f.legacyDocs.set('caixas_base',{revision:1,rows:[]});
 await assert.rejects(f.repo.load('caixas_base'),/LEGACY_PRESENT/);
 await assert.rejects(f.repo.replace('caixas_base',1,[{id:'C'}]),/LEGACY_PRESENT/);
});
test('box writes cannot silently join unsupported cross-collection batches or SharePoint',async()=>{
 const f=fixture();
 await assert.rejects(f.repo.replaceBatch([
  {collection:'caixas_base',expectedRevision:0,rows:[]},
  {collection:'lancamentos',expectedRevision:0,rows:[]}
 ]),/BATCH_UNAVAILABLE/);
 assert.equal(f.getWrites(),0);
 assert.equal(f.manifests.size,0);
 assert.deepEqual(await f.repo.load('caixas_base'),{revision:0,rows:[]});
});

test('recovery of other operational collections fails when legacy boxes coexist with manifest authority',async()=>{
 const f=fixture();
 f.legacyDocs.set('lancamentos',{revision:1,rows:[{id:'L'}]});
 assert.equal((await f.repo.loadRequired('lancamentos')).rows.length,1);
 f.legacyDocs.set('caixas_base',{revision:1,rows:[]});
 await assert.rejects(f.repo.loadRequired('lancamentos'),/FIRESTORE_BOX_MANIFEST_LEGACY_PRESENT/);
 await assert.rejects(f.repo.loadRequired('caixas_base'),/FIRESTORE_BOX_MANIFEST_LEGACY_PRESENT/);
});

test('production manifest requires exact authorized Firebase user and nonempty API key',()=>{
 const env={FIRESTORE_ONLY:'true',FIRESTORE_BACKEND_TARGET:'cd-produtividade',
  FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',
  FIRESTORE_BACKEND_DATABASE_ID:'(default)',FIRESTORE_BACKEND_UID:'PLBc4nourMW6OsxipJWzVPop3Qg2',
  FIRESTORE_BACKEND_API_KEY:'test-key'};
 assert.equal(pagedBoxesProductionRequested(env),true);
 assert.throws(()=>pagedBoxesProductionRequested({...env,FIRESTORE_BACKEND_UID:'other'}),/TARGET_INVALID/);
 assert.throws(()=>pagedBoxesProductionRequested({...env,FIRESTORE_BACKEND_API_KEY:' '}),/TARGET_INVALID/);
});
