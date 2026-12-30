import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planReconciledBoxPromotion} from '../server/firestoreBoxPromotionPlan.ts';
const stable=(value:unknown)=>JSON.stringify(value,(_k,v)=>
 v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=(value:unknown)=>createHash('sha256').update(stable(value)).digest('hex');
const make=()=>{
 const pages=[[{id:'b2',caixa:'CX2',pedido:'P2',itens:2}],
  [{id:'b1',caixa:'CX1',pedido:'P1',itens:1}]];
 const sourceDigest='a'.repeat(64),baseRevision='baseline',overlayRevision='overlay';
 const candidateDigest=hash({source:sourceDigest,baseRevision,overlayRevision,overlayReceipts:6,
  boxes:hash(pages.flat().sort((a,b)=>a.id.localeCompare(b.id)))});
 return {pages,source:{sourceDigest,candidateDigest,baseRevision,overlayRevision,
  overlayReceipts:6,boxCount:2,pageHashes:pages.map(hash)}};
};
test('validated candidate produces a deterministic operational page plan',()=>{
 const {pages,source}=make();
 const result=planReconciledBoxPromotion(source,pages);
 assert.equal(result.boxCount,2);
 assert.equal(result.sourcePages,2);
 assert.equal(result.operationalPages,1);
 assert.equal(result.candidateDigest,source.candidateDigest);
 assert.deepEqual(result.rows.map(row=>row.id),['b1','b2']);
});
test('candidate page mutation cannot be promoted',()=>{
 const {pages,source}=make();pages[0][0].itens=99;
 assert.throws(()=>planReconciledBoxPromotion(source,pages),/PAGE_CORRUPT/);
});
test('duplicate box codes cannot be promoted even with matching digests',()=>{
 const {pages,source}=make();
 pages[1][0].caixa='cx2';
 source.pageHashes=pages.map(hash);
 source.candidateDigest=hash({source:source.sourceDigest,baseRevision:source.baseRevision,
  overlayRevision:source.overlayRevision,overlayReceipts:6,
  boxes:hash(pages.flat().sort((a,b)=>a.id.localeCompare(b.id)))});
 assert.throws(()=>planReconciledBoxPromotion(source,pages),/DUPLICATE/);
});
test('incorrect global digest cannot be promoted',()=>{
 const {pages,source}=make();source.candidateDigest='f'.repeat(64);
 assert.throws(()=>planReconciledBoxPromotion(source,pages),/DIGEST_MISMATCH/);
});
