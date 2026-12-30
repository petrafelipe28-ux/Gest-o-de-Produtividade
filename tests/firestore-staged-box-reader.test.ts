import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {STAGED_BOX_DIGEST,verifyStagedBoxes} from '../server/firestoreStagedBoxReader.ts';
const stable=(v:unknown)=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)
 ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const hash=(v:unknown)=>createHash('sha256').update(stable(v)).digest('hex');
function fixture(){
 const pages=new Map<string,Record<string,unknown>>();
 const hashes:string[]=[];
 let next=0;
 for(let i=0;i<57;i++){
  const count=i<56?740:703;
  const rows=Array.from({length:count},()=>{
   const n=next++;
   return {id:'id_'+n,caixa:'BOX_'+n,pedido:'P_'+n,itens:1};
  });
  const id=STAGED_BOX_DIGEST+'_'+String(i).padStart(3,'0');
  const sha256=hash(rows);
  hashes.push(sha256);
  pages.set(id,{sourceDigest:STAGED_BOX_DIGEST,sha256,rows,rowCount:rows.length,
   bytes:Buffer.byteLength(JSON.stringify(rows))});
 }
 assert.equal(next,42143);
 pages.set(STAGED_BOX_DIGEST+'_manifest',{sourceDigest:STAGED_BOX_DIGEST,
  status:'staged_preliminary_not_authoritative',rowCount:42143,pageCount:57,
  baseCount:41687,overlayCount:456,pageHashes:hashes});
 return pages;
}
test('verifies 57 immutable pages without activating authority',async()=>{
 const docs=fixture();
 const result=await verifyStagedBoxes({read:async id=>docs.get(id)||null});
 assert.equal(result.rowCount,42143);
 assert.equal(result.pageCount,57);
 assert.equal(result.authorityReady,false);
});
test('rejects a missing immutable page',async()=>{
 const docs=fixture();docs.delete(STAGED_BOX_DIGEST+'_003');
 await assert.rejects(()=>verifyStagedBoxes({read:async id=>docs.get(id)||null}),
  /FIRESTORE_STAGED_BOX_PAGE_INVALID_3/);
});
test('rejects content modified after its hash was staged',async()=>{
 const docs=fixture();const page=docs.get(STAGED_BOX_DIGEST+'_001')!;
 (page.rows as Array<{pedido:string}>)[0].pedido='tampered';
 await assert.rejects(()=>verifyStagedBoxes({read:async id=>docs.get(id)||null}),
  /FIRESTORE_STAGED_BOX_PAGE_INVALID_1/);
});
test('rejects manifest changes during the read',async()=>{
 const docs=fixture();let manifestReads=0;
 await assert.rejects(()=>verifyStagedBoxes({read:async id=>{
  const value=docs.get(id)||null;
  if(id.endsWith('_manifest')&&++manifestReads===2)return {...value,status:'changed'};
  return value;
 }}),/FIRESTORE_STAGED_BOX_MANIFEST_CHANGED/);
});
