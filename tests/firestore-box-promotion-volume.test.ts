import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planCompactBoxPromotion,publishBoxCandidateScalable,type PromotionStore} from '../server/firestoreBoxesPromotion.ts';
import {recoverBoxesSnapshot} from '../server/launchSnapshotRecovery.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');

test('57 compact source parts promote 42143 synthetic boxes within bounded transactions',async()=>{
 const total=42143,sourceParts=57,rowsPerPart=Math.ceil(total/sourceParts);
 const parts:any[]=[],proofs:Array<[number,string]>=[];
 for(let index=0;index<sourceParts;index++){
  const begin=index*rowsPerPart;
  const rows=Array.from({length:Math.max(0,Math.min(rowsPerPart,total-begin))},(_,j)=>{
   const id=String(begin+j).padStart(8,'0');
   return {kind:'base',row:{id,caixa:'BOX-'+id,pedido:'ORDER-'+id,itens:1}};
  });
  const payload=JSON.stringify(rows),checksum=hash(payload);
  parts.push({payload,checksum,count:rows.length,index});
  proofs.push([rows.length,checksum]);
 }
 const digest=hash(JSON.stringify({base:['base',String(total)],overlay:['overlay','0','base','0'],parts:proofs}));
 const manifest={digest,status:'preliminary_verified',source:'redis_durable_plus_additive_overlay',
  count:total,parts:sourceParts,baseRevision:'base',overlayRevision:'overlay',
  baseCount:total,overlayCount:0};
 const source='_migration_compact_caixas/'+digest;
 const data=new Map<string,any>([[source,manifest]]);
 parts.forEach((part,index)=>data.set(source+'-p'+index,{...part,snapshot:digest}));
 let transactions=0,maxReads=0;
 const store:PromotionStore={
  read:async path=>structuredClone(data.get(path)??null),
  transaction:async fn=>{
   transactions++;let reads=0;
   const creates:Array<[string,unknown]>=[];
   const result=await fn({
    read:async path=>{reads++;return structuredClone(data.get(path)??null);},
    create:(path,value)=>creates.push([path,structuredClone(value)])
   });
   maxReads=Math.max(maxReads,reads);
   for(const [path,value] of creates){
    assert.equal(data.has(path),false,'create-only candidate writes');
    data.set(path,value);
   }
   return result;
  }
 };
 const plan=await planCompactBoxPromotion(store,digest,0);
 assert.equal(plan.report.input,total);
 assert.equal(plan.report.output,total);
 assert.equal(plan.source.parts.length,sourceParts);
 assert.equal(plan.report.authorityPublished,false);
 const published=await publishBoxCandidateScalable(store,plan);
 assert.equal(published.authorityPublished,false);
 assert.equal(published.publicationStrategy,'bounded_per_part');
 assert.equal(published.publicationStatus,'staged_unverified');
 assert.ok(maxReads<=2,'no global source/destination transaction');
 assert.ok(transactions>=sourceParts);
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 assert.equal(data.has(target),false,'staged parts must never be canonical authority');
 const actual=await recoverBoxesSnapshot(plan.snapshot.manifest,async i=>data.get(target+'-p'+i));
 assert.equal(actual.length,total);
 assert.equal(new Set(actual.map(row=>row.id)).size,total);
 assert.equal(new Set(actual.map(row=>row.caixa)).size,total);
 assert.equal(data.has('config/firestore_only_migration_authority'),false);
 const before=data.size;
 await publishBoxCandidateScalable(store,plan);
 assert.equal(data.size,before,'idempotent retry must not create extra snapshots');
});
