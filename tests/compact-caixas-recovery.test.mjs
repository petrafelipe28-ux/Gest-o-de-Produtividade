import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {recoverCompactCaixas,inspectLegacyBoxEnvelopes,compareLegacyDeletionProof} from '../server/compactCaixasRecovery.ts';
const hash=s=>createHash('sha256').update(s).digest('hex');
function fixture(){
 const rows=Array.from({length:1601},(_,i)=>({kind:i<1500?'base':'overlay',row:{id:'id_'+String(i).padStart(5,'0'),caixa:String(1600000000+i),pedido:String(530000000+i),itens:1,...(i?{data_captacao:'2026-12-14T00:00:00Z'}:{})}}));
 const parts=[];for(let i=0;i<rows.length;i+=750){const payload=JSON.stringify(rows.slice(i,i+750));parts.push({payload,count:Math.min(750,rows.length-i),checksum:hash(payload),index:parts.length});}
 const manifest={status:'preliminary_verified',source:'redis_durable_plus_additive_overlay',count:1601,parts:parts.length,baseCount:1500,overlayCount:101,baseRevision:'12:synthetic',overlayRevision:'overlay-synthetic'};
 manifest.digest=hash(JSON.stringify({base:[manifest.baseRevision,'1500'],overlay:[manifest.overlayRevision,'101',manifest.baseRevision,'5'],parts:parts.map(x=>[x.count,x.checksum])}));
 for(const p of parts)p.snapshot=manifest.digest;
 return {manifest,parts};
}
test('complete compact recovery verifies the root, optional date and explicit non-authority status',async()=>{
 const f=fixture();let calls=0;
 const result=await recoverCompactCaixas(f.manifest,async i=>{calls++;return f.parts[i];},5);
 assert.equal(result.items.length,1601);assert.equal(calls,3);assert.equal(result.baseCount,1500);assert.equal(result.overlayCount,101);
 assert.equal(result.items[0].data_captacao,undefined);assert.equal(result.authorityReady,false);assert.equal(result.verified,true);
});
test('missing part, wrong receipt count, duplicate ID/code and changed content fail without a partial result',async()=>{
 const f=fixture();
 await assert.rejects(recoverCompactCaixas(f.manifest,async i=>f.parts[i],6),/incompleta/);
 await assert.rejects(recoverCompactCaixas(f.manifest,async i=>i===1?null:f.parts[i],5),/incompleta/);
 const bad=structuredClone(f.parts);const rows=JSON.parse(bad[1].payload);rows[0].row.id='id_00000';bad[1].payload=JSON.stringify(rows);bad[1].checksum=hash(bad[1].payload);
 await assert.rejects(recoverCompactCaixas(f.manifest,async i=>bad[i],5),/incompleta/);
 const substituted=structuredClone(f.parts);const changed=JSON.parse(substituted[2].payload);changed[0].row.itens=99;substituted[2].payload=JSON.stringify(changed);substituted[2].checksum=hash(substituted[2].payload);
 await assert.rejects(recoverCompactCaixas(f.manifest,async i=>substituted[i],5),/incompleta/);
});
test('failed read, wrong manifest counts, oversize part and wrong provenance fail closed',async()=>{
 const f=fixture();
 await assert.rejects(recoverCompactCaixas(f.manifest,async()=>{throw Error('offline');},5),/offline/);
 for(const patch of [{count:1600},{parts:0},{status:'active'},{source:'other'}])await assert.rejects(recoverCompactCaixas({...f.manifest,...patch},async i=>f.parts[i],5),/incompleta/);
 const wrong=structuredClone(f.parts);wrong[0].index=3;
 await assert.rejects(recoverCompactCaixas(f.manifest,async i=>wrong[i],5),/incompleta/);
});
test('incomplete legacy envelopes are classified without inventing deletions or modifying rows',()=>{
 const items=[{id:'a',caixa:'123',pedido:'987',itens:1,updatedAt:'2026-12-14T15:00:00Z'},{id:'b',caixa:'456',pedido:'986',itens:2}],before=structuredClone(items);
 const entries=[['123',JSON.stringify({code:'123',at:'2026-12-13T15:00:00Z'})],['456',JSON.stringify({code:'456',at:'2026-12-13T15:00:00Z'})],['789',JSON.stringify({code:'789',at:'2026-12-13T15:00:00Z'})],['999',JSON.stringify({code:'999',at:'2026-12-13T15:00:00Z',item:null})]];
 const result=inspectLegacyBoxEnvelopes(items,entries);
 assert.deepEqual(result,{missingItem:3,foundInCompact:2,coveredByNewerUpsert:1,missingFromCompact:1,olderOrUndated:1,invalidEnvelope:0});
 assert.deepEqual(items,before);assert.equal(items.length,2);
});
test('only an explicit historical ID/code tombstone proves removal; mere absence never does',()=>{
 const rows=[{id:'historic-id',caixa:'123'},{id:'other-id',caixa:'456'}];
 assert.deepEqual(compareLegacyDeletionProof(['123','456','789'],rows,['historic-id','789']),{checked:3,foundHistorically:2,provedRemoved:2,unresolved:1});
 assert.equal(compareLegacyDeletionProof(['123'],rows,[]).unresolved,1);
});
