import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridRecoveryCoordinator.ts','server/hybridPaginatedSnapshot.ts','server/hybridFirestoreAudit.ts'],bundle:true,platform:'node',format:'esm',write:false,outdir:'out'});
const mods=await Promise.all(compiled.outputFiles.map(async x=>import('data:text/javascript;base64,'+Buffer.from(x.text).toString('base64'))));
const {recoverHybridSnapshot}=mods.find(x=>x.recoverHybridSnapshot);
const {loadCompleteHybridPages}=mods.find(x=>x.loadCompleteHybridPages);
const {auditFirestoreCollection}=mods.find(x=>x.auditFirestoreCollection);
const boundaryId='a'.repeat(64),digest='b'.repeat(64);
function source(rows,revision,fullDigest){
 return {revision:async()=>revision,digest:fullDigest?async()=>fullDigest:undefined,
 page:async(cursor,limit)=>{
  const offset=cursor===null?0:Number(cursor);
  const next=offset+limit;
  return {rows:rows.slice(offset,next),nextCursor:next<rows.length?String(next):null};
 }};
}
test('paginated complete Redis snapshot passes through recovery with digest',async()=>{
 const redis=source([{id:'historical'},{id:'imported'}],'243',digest);
 const firestore=source([{id:'imported'},{id:'new'}],'f1');
 const tombstones=source([],'t1');
 const result=await recoverHybridSnapshot({
  boundary:async()=>({version:1,state:'active',id:boundaryId,sourceRevision:'243',sourceDigest:digest,activatedAt:'2026-12-23T12:00:00Z'}),
  redis:()=>loadCompleteHybridPages(redis,{pageSize:1}),
  destinationRevisions:async()=>({firestore:'f1',tombstones:'t1'}),
  firestore:()=>loadCompleteHybridPages(firestore,{pageSize:1}),
  tombstones:()=>loadCompleteHybridPages(tombstones,{pageSize:1})
 });
 assert.deepEqual(result.rows.map(r=>r.id),['historical','imported','new']);
});
test('missing trusted Redis digest cannot pass the durable recovery boundary',async()=>{
 const redis=source([{id:'historical'}],'243');
 await assert.rejects(recoverHybridSnapshot({
  boundary:async()=>({version:1,state:'active',id:boundaryId,sourceRevision:'243',sourceDigest:digest,activatedAt:'2026-12-23T12:00:00Z'}),
  redis:()=>loadCompleteHybridPages(redis),
  firestore:()=>loadCompleteHybridPages(source([],'f1')),
  tombstones:()=>loadCompleteHybridPages(source([],'t1'))
 }),/source_changed_or_incomplete/);
});

test('authenticated paged Firestore audits feed recovery behind a common revision window',async()=>{
 const revisions={firestore:'f1',tombstones:'t1'};
 const auditPort=(rows,key)=>({
  authenticated:()=>true,revision:async()=>revisions[key],count:async()=>rows.length,
  page:async(after,limit)=>rows.filter(row=>after===null||row.id>after).slice(0,limit)
 });
 const redis=source([{id:'historical'}],'243',digest);
 const launches=auditPort([{id:'new'}],'firestore');
 const deletes=auditPort([{id:'historical',deletedAt:'2026-12-23T12:01:00Z',boundaryId}],'tombstones');
 const input={
  boundary:async()=>({version:1,state:'active',id:boundaryId,sourceRevision:'243',sourceDigest:digest,activatedAt:'2026-12-23T12:00:00Z'}),
  redis:()=>loadCompleteHybridPages(redis),destinationRevisions:async()=>({...revisions}),
  firestore:()=>auditFirestoreCollection(launches,{pageSize:1}),
  tombstones:()=>auditFirestoreCollection(deletes,{pageSize:1})
 };
 assert.deepEqual((await recoverHybridSnapshot(input)).rows,[{id:'new'}]);
 const original=input.tombstones;
 input.tombstones=async()=>{revisions.firestore='f2';return original();};
 await assert.rejects(recoverHybridSnapshot(input),/destination_changed_during_recovery/);
});
