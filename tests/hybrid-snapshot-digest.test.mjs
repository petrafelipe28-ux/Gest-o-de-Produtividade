import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridSnapshotDigest.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {digestCompleteHybridRows,verifyCompleteHybridSnapshotDigest}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const proof={authenticated:true,complete:true,revisionStable:true};
test('full digest is stable across row and object property order',()=>{
 const a=[{id:'b',payload:{z:1,a:2}},{id:'a',count:4}];
 const b=[{count:4,id:'a'},{payload:{a:2,z:1},id:'b'}];
 assert.match(digestCompleteHybridRows(a,proof),/^[a-f0-9]{64}$/);
 assert.equal(digestCompleteHybridRows(a,proof),digestCompleteHybridRows(b,proof));
});
test('same-count replacement or content mutation changes digest',()=>{
 const a=[{id:'a',v:1},{id:'b',v:2}];
 assert.notEqual(digestCompleteHybridRows(a,proof),digestCompleteHybridRows([{id:'a',v:1},{id:'c',v:2}],proof));
 assert.notEqual(digestCompleteHybridRows(a,proof),digestCompleteHybridRows([{id:'a',v:9},{id:'b',v:2}],proof));
});
test('rejects incomplete, unauthenticated or unstable snapshots',()=>{
 for(const field of ['authenticated','complete','revisionStable']){
  assert.throws(()=>digestCompleteHybridRows([{id:'a'}],{...proof,[field]:false}),/unverified_snapshot/);
 }
});
test('rejects duplicate IDs and unsupported values',()=>{
 assert.throws(()=>digestCompleteHybridRows([{id:'a'},{id:'a'}],proof),/invalid_or_duplicate_id/);
 assert.throws(()=>digestCompleteHybridRows([{id:'a',v:undefined}],proof),/invalid_value/);
});

test('pinned digest matches independently hashed complete rows',()=>{
 const rows=[{id:'old',v:1},{id:'new',v:2}];
 const digest=digestCompleteHybridRows(rows,proof);
 assert.equal(verifyCompleteHybridSnapshotDigest({rows,complete:true,revision:'243'},{revision:'243',digest},proof),digest);
});
test('same-count row replacement cannot pass pinned digest',()=>{
 const original=[{id:'old',v:1},{id:'new',v:2}];
 const digest=digestCompleteHybridRows(original,proof);
 const changed=[{id:'old',v:1},{id:'other',v:2}];
 assert.throws(()=>verifyCompleteHybridSnapshotDigest({rows:changed,complete:true,revision:'243'},{revision:'243',digest},proof),/snapshot_digest_mismatch/);
});
test('rejects mismatched revision, incomplete snapshot and untrusted digest',()=>{
 const rows=[{id:'old'}],digest=digestCompleteHybridRows(rows,proof);
 assert.throws(()=>verifyCompleteHybridSnapshotDigest({rows,complete:true,revision:'244'},{revision:'243',digest},proof),/revision_or_completeness_mismatch/);
 assert.throws(()=>verifyCompleteHybridSnapshotDigest({rows,complete:false,revision:'243'},{revision:'243',digest},proof),/revision_or_completeness_mismatch/);
 assert.throws(()=>verifyCompleteHybridSnapshotDigest({rows,complete:true,revision:'243'},{revision:'243',digest:'not-a-digest'},proof),/invalid_expected_digest/);
});
