import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository, type OperationalCollection, type OperationalSnapshot} from '../server/firestoreOperationalRepository.ts';
import {commitFreshLaunchEdits} from '../server/firestoreLaunchEdit.ts';

function storage(){
 const data=new Map<OperationalCollection,OperationalSnapshot>();
 return {data,
  async read(c:OperationalCollection){return structuredClone(data.get(c)??null);},
  async compareAndSwap(c:OperationalCollection,rev:number,next:OperationalSnapshot){
   if((data.get(c)?.revision??0)!==rev)return false;
   data.set(c,structuredClone(next));return true;
  },
  async compareAndSwapBatch(changes:ReadonlyArray<{collection:OperationalCollection;expectedRevision:number;next:OperationalSnapshot}>){
   if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
   for(const c of changes)data.set(c.collection,structuredClone(c.next));
   return true;
  }};
}
async function fixture(){
 const s=storage(),repo=createOperationalRepository(s);
 await repo.replace('lancamentos',0,[{id:'l1',itens:1,separador_id:'op1'}]);
 await repo.replace('separadores',0,[{id:'op1',nome:'A',ativo:true}]);
 return {s,repo,launches:await repo.load('lancamentos'),roster:await repo.load('separadores')};
}
test('simultaneous edits from independent clients cannot overwrite the winning edit',async()=>{
 const {s,repo,launches,roster}=await fixture();
 const other=createOperationalRepository(s);
 const results=await Promise.allSettled([2,3].map((itens,i)=>commitFreshLaunchEdits(i?other:repo,{launches,roster,items:[{id:'l1',itens,separador_id:'op1'}]})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const rejected=results.find(r=>r.status==='rejected');
 assert.equal(rejected?.status==='rejected'&&rejected.reason.code,'FIRESTORE_OPERATIONAL_CONFLICT');
 assert.equal(rejected?.status==='rejected'&&rejected.reason.statusCode,409);
 const saved=await repo.load('lancamentos');
 assert.ok([2,3].includes((saved.rows[0] as {itens:number}).itens));
 assert.equal(saved.revision,2);
});
test('roster change between validation and commit rejects the edit without changing launches',async()=>{
 const {s,repo,launches,roster}=await fixture();
 const original=s.compareAndSwapBatch;
 s.compareAndSwapBatch=async changes=>{
  await repo.replace('separadores',roster.revision,[{id:'op1',nome:'B',ativo:false}]);
  return original(changes);
 };
 await assert.rejects(commitFreshLaunchEdits(repo,{launches,roster,items:[{id:'l1',itens:2,separador_id:'op1'}]}),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
 assert.deepEqual(await repo.load('lancamentos'),launches);
 assert.equal((await repo.load('separadores')).revision,2);
});
