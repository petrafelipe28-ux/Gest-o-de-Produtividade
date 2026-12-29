import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {planCompactBoxPromotion,publishBoxCandidate,publishBoxCandidateScalable,type PromotionStore} from '../server/firestoreBoxesPromotion.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function fixture(rows=[{kind:'base',row:{id:'a',caixa:'c1',pedido:'p1',itens:1}}]){
 const payload=JSON.stringify(rows),checksum=hash(payload),digest=hash(JSON.stringify({base:['b',String(rows.length)],overlay:['o','0','b','0'],parts:[[rows.length,checksum]]}));
 const data=new Map<string,any>([[`_migration_compact_caixas/${digest}`,{digest,status:'preliminary_verified',source:'redis_durable_plus_additive_overlay',count:rows.length,parts:1,baseRevision:'b',overlayRevision:'o',baseCount:rows.length,overlayCount:0}],[`_migration_compact_caixas/${digest}-p0`,{payload,checksum,count:rows.length,index:0,snapshot:digest}]]);
 const store:PromotionStore={read:async path=>structuredClone(data.get(path)??null),transaction:async fn=>{
  const writes:Array<[string,unknown]>=[];
  const result=await fn({read:async path=>structuredClone(data.get(path)??null),create:(path,value)=>{writes.push([path,structuredClone(value)])}});
  for(const [path,value] of writes)data.set(path,value);return result;
 }};
 return {digest,data,store};
}
test('dry plan verifies source and produces recoverable candidate without writes',async()=>{
 const {digest,data,store}=fixture(),before=data.size;
 const plan=await planCompactBoxPromotion(store,digest,0);
 assert.equal(data.size,before);assert.equal(plan.report.input,1);assert.equal(plan.report.output,1);assert.equal(plan.report.authorityPublished,false);
 assert.equal(plan.report.verificationWithinLimit,true);
 assert.ok(plan.report.verificationBytes>0);
 assert.equal(plan.report.verificationDocuments,4);
 assert.ok(plan.report.sourceBytes>0);
 assert.ok(plan.report.candidateBytes>0);
 assert.ok(plan.report.largestSourcePartBytes>0);
 assert.ok(plan.report.largestCandidatePartBytes>0);
 assert.equal(plan.report.verificationBytes,plan.report.sourceBytes+plan.report.candidateBytes-1);
 await publishBoxCandidate(store,plan);await publishBoxCandidate(store,plan);
 assert.equal(data.get(`_canonical_caixas_snapshots/${plan.snapshot.manifest.digest}`).status,'canonical_verified');
 assert.equal([...data.keys()].some(key=>key.startsWith('config/')),false);
});
test('missing part, corruption, revision mismatch and duplicate IDs fail without publishing',async()=>{
 for(const mode of ['missing','corrupt','revision','duplicate'] as const){
  const f=mode==='duplicate'?fixture([{kind:'base',row:{id:'a',caixa:'c1',pedido:'p1',itens:1}},{kind:'base',row:{id:'a',caixa:'c2',pedido:'p2',itens:1}}]):fixture();
  const key=`_migration_compact_caixas/${f.digest}`;
  if(mode==='missing')f.data.delete(`${key}-p0`);
  if(mode==='corrupt')f.data.set(`${key}-p0`,{...f.data.get(`${key}-p0`),payload:'[]'});
  if(mode==='revision')f.data.set(key,{...f.data.get(key),baseRevision:'changed'});
  await assert.rejects(planCompactBoxPromotion(f.store,f.digest,0));
  assert.equal([...f.data.keys()].some(path=>path.startsWith('_canonical_caixas_snapshots/')),false);
 }
});
test('CLI refuses cloud or non-isolated targets before opening a connection',()=>{
 const result=spawnSync(process.execPath,['--import','tsx','scripts/firestore-box-promotion-emulator.ts',`--compact-id=${'a'.repeat(64)}`,'--overlay-receipts=0','--commit-emulator'],{
  encoding:'utf8',env:{...process.env,FIRESTORE_EMULATOR_HOST:'',FIREBASE_PROJECT_ID:'cd-produtividade'}
 });
 assert.notEqual(result.status,0);assert.match(result.stderr,/PROMOTION_EMULATOR_REQUIRED/);
});

test('dry-run reports oversized verification while publication fails closed without writes',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const oversized={...plan,report:{...plan.report,verificationWithinLimit:false,verificationBytes:8_000_001}};
 const before=f.data.size;
 await assert.rejects(publishBoxCandidate(f.store,oversized),/PROMOTION_ATOMIC_VERIFICATION_LIMIT/);
 assert.equal(f.data.size,before);
});

test('existing incompatible canonical manifest fails before creating any parts',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const target=`_canonical_caixas_snapshots/${plan.snapshot.manifest.digest}`;
 f.data.set(target,{status:'foreign-manifest'});
 const before=f.data.size;
 await assert.rejects(publishBoxCandidate(f.store,plan),/PROMOTION_DESTINATION_CONFLICT/);
 assert.equal(f.data.size,before);
 assert.equal([...f.data.keys()].filter(path=>path.startsWith(target+'-p')).length,0);
});

test('publication recomputes limits even if a caller forges the dry-run flag',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const oversized={...plan,source:{...plan.source,parts:[...plan.source.parts,{payload:'x'.repeat(8_000_001)}]}};
 const before=f.data.size;
 await assert.rejects(publishBoxCandidate(f.store,oversized),/PROMOTION_ATOMIC_VERIFICATION_LIMIT/);
 assert.equal(f.data.size,before);
 assert.equal([...f.data.keys()].some(path=>path.startsWith('_canonical_caixas_snapshots/')),false);
});

test('publication rejects forged candidate before any writes',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const forged={...plan,snapshot:{...plan.snapshot,manifest:{...plan.snapshot.manifest,count:2}}};
 const before=f.data.size;
 await assert.rejects(publishBoxCandidate(f.store,forged),/PROMOTION_PLAN_DIVERGENCE/);
 assert.equal(f.data.size,before);
 assert.equal([...f.data.keys()].some(path=>path.startsWith('_canonical_caixas_snapshots/')),false);
});

test('scalable candidate publication succeeds without global verification transaction',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const largeReport={...plan,report:{...plan.report,verificationWithinLimit:false,verificationBytes:9_000_000}};
 const result=await publishBoxCandidateScalable(f.store,largeReport);
 assert.equal(result.publicationStrategy,'bounded_per_part');
 assert.equal(result.publicationStatus,'staged_unverified');
 assert.equal(result.authorityPublished,false);
 await publishBoxCandidateScalable(f.store,largeReport);
 assert.equal(f.data.has('_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest),false);
 assert.ok(f.data.has('_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest+'-p0'));
 assert.equal([...f.data.keys()].some(path=>path.startsWith('config/')),false);
});
test('scalable publisher refuses source mutation before committing manifest',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const key='_migration_compact_caixas/'+f.digest+'-p0';
 f.data.set(key,{...f.data.get(key),payload:'[]'});
 await assert.rejects(publishBoxCandidateScalable(f.store,plan),/PROMOTION_SOURCE_CHANGED/);
 assert.equal([...f.data.keys()].some(path=>path.startsWith('_canonical_caixas_snapshots/')),false);
});

test('scalable publisher handles 57 compact parts without a large transaction',async()=>{
 const count=57,rowsPerPart=20,parts:any[]=[],proofs:Array<[number,string]>=[];
 for(let i=0;i<count;i++){
  const rows=Array.from({length:rowsPerPart},(_,j)=>{
   const id=String(i*rowsPerPart+j).padStart(6,'0');
   return {kind:'base',row:{id,caixa:'BOX-'+id,pedido:'P-'+id,itens:1}};
  });
  const payload=JSON.stringify(rows),checksum=hash(payload);
  parts.push({payload,checksum,count:rows.length,index:i});
  proofs.push([rows.length,checksum]);
 }
 const digest=hash(JSON.stringify({base:['b',String(count*rowsPerPart)],overlay:['o','0','b','0'],parts:proofs}));
 const manifest={digest,status:'preliminary_verified',source:'redis_durable_plus_additive_overlay',count:count*rowsPerPart,parts:count,baseRevision:'b',overlayRevision:'o',baseCount:count*rowsPerPart,overlayCount:0};
 const data=new Map<string,any>([['_migration_compact_caixas/'+digest,manifest]]);
 parts.forEach((part,i)=>data.set('_migration_compact_caixas/'+digest+'-p'+i,{...part,snapshot:digest}));
 let maxReads=0,transactions=0;
 const store:PromotionStore={read:async path=>structuredClone(data.get(path)??null),transaction:async fn=>{
  transactions++;let reads=0;const writes:Array<[string,unknown]>=[];
  const result=await fn({read:async path=>{reads++;return structuredClone(data.get(path)??null);},create:(path,value)=>writes.push([path,structuredClone(value)])});
  maxReads=Math.max(maxReads,reads);
  for(const [path,value] of writes)data.set(path,value);
  return result;
 }};
 const plan=await planCompactBoxPromotion(store,digest,0);
 assert.equal(plan.report.input,1140);
 const result=await publishBoxCandidateScalable(store,plan);
 assert.equal(result.publicationStrategy,'bounded_per_part');
 assert.ok(maxReads<=2,'each transaction reads no more than two documents');
 assert.ok(transactions>=count);
 assert.equal(data.has('_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest),false);
 assert.equal(data.get('_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest+'-p0').snapshot,plan.snapshot.manifest.digest);
});

test('scalable publisher detects source mutation during candidate staging',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const source='_migration_compact_caixas/'+f.digest+'-p0';
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 let changed=false;
 const store:PromotionStore={
  read:f.store.read,
  transaction:async fn=>{
   const result=await f.store.transaction(fn);
   if(!changed&&f.data.has(target+'-p0')){
    changed=true;
    f.data.set(source,{...f.data.get(source),payload:'[]'});
   }
   return result;
  }
 };
 await assert.rejects(publishBoxCandidateScalable(store,plan),/PROMOTION_SOURCE_CHANGED/);
 assert.equal(changed,true);
 assert.equal(f.data.has(target),false);
});
test('scalable publisher rejects conflicting candidate part without publishing manifest',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 f.data.set(target+'-p0',{payload:'foreign'});
 await assert.rejects(publishBoxCandidateScalable(f.store,plan),/PROMOTION_DESTINATION_CONFLICT/);
 assert.equal(f.data.has(target),false);
});

// Include full-scale synthetic volume coverage in the existing CI test entrypoint.
import './firestore-box-promotion-volume.test.ts';

test('scalable publisher never commits a canonical manifest even if source changes after its final read',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const source='_migration_compact_caixas/'+f.digest+'-p0';
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 let changed=false;
 const store:PromotionStore={
  transaction:f.store.transaction,
  read:async path=>{
   const result=await f.store.read(path);
   // Mutate source just after its final recheck, while destination is read.
   if(!changed&&path===target+'-p0'){
    changed=true;
    f.data.set(source,{...f.data.get(source),payload:'[]'});
   }
   return result;
  }
 };
 const report=await publishBoxCandidateScalable(store,plan);
 assert.equal(report.publicationStatus,'staged_unverified');
 assert.equal(changed,true);
 assert.equal(f.data.has(target),false);
 assert.ok(f.data.has(target+'-p0'));
});

test('scalable staging refuses a preexisting matching canonical manifest',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 f.data.set(target,structuredClone(plan.snapshot.manifest));
 const before=f.data.size;
 await assert.rejects(publishBoxCandidateScalable(f.store,plan),/PROMOTION_CANONICAL_MANIFEST_PRESENT/);
 assert.equal(f.data.size,before);
 assert.equal(f.data.has(target+'-p0'),false);
});

test('scalable staging refuses changed source root before writing candidate parts',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const source='_migration_compact_caixas/'+f.digest;
 f.data.set(source,{...f.data.get(source),baseRevision:'mutated'});
 const before=f.data.size;
 await assert.rejects(publishBoxCandidateScalable(f.store,plan),/PROMOTION_SOURCE_CHANGED/);
 assert.equal(f.data.size,before);
 assert.equal([...f.data.keys()].some(k=>k.startsWith('_canonical_caixas_snapshots/')),false);
});

test('scalable staging detects source root mutation while creating candidate parts',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const source='_migration_compact_caixas/'+f.digest;
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 let mutated=false;
 const store:PromotionStore={
  read:f.store.read,
  transaction:async fn=>{
   const result=await f.store.transaction(fn);
   if(!mutated&&f.data.has(target+'-p0')){
    mutated=true;f.data.set(source,{...f.data.get(source),overlayRevision:'changed'});
   }
   return result;
  }
 };
 await assert.rejects(publishBoxCandidateScalable(store,plan),/PROMOTION_SOURCE_CHANGED/);
 assert.equal(mutated,true);
 assert.equal(f.data.has(target),false);
});

test('scalable staging refuses a canonical manifest published during staging',async()=>{
 const f=fixture(),plan=await planCompactBoxPromotion(f.store,f.digest,0);
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 let injected=false;
 const store:PromotionStore={
  transaction:f.store.transaction,
  read:async path=>{
   if(!injected&&path===target+'-p0'&&f.data.has(target+'-p0')){
    injected=true;f.data.set(target,plan.snapshot.manifest);
   }
   return f.store.read(path);
  }
 };
 await assert.rejects(publishBoxCandidateScalable(store,plan),/PROMOTION_CANONICAL_MANIFEST_PRESENT/);
 assert.equal(injected,true);
});
