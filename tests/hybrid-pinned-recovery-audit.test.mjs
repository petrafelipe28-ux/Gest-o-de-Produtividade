import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridPinnedRecoveryAudit.ts','server/hybridSnapshotDigest.ts'],bundle:true,platform:'node',format:'esm',write:false,outdir:'out'});
const modules=await Promise.all(compiled.outputFiles.map(async f=>import('data:text/javascript;base64,'+Buffer.from(f.text).toString('base64'))));
const {verifyPinnedRedisRecoverySnapshot}=modules.find(m=>m.verifyPinnedRedisRecoverySnapshot);
const {digestCompleteHybridRows}=modules.find(m=>m.digestCompleteHybridRows);
const evidence={authenticated:true,complete:true,revisionStable:true};
function fixture(){
 const rows=[{id:'a',count:1},{id:'b',count:2}],digest=digestCompleteHybridRows(rows,evidence);
 return {snapshot:{rows,complete:true,revision:'243',digest},boundary:{sourceRevision:'243',sourceDigest:digest}};
}
test('independent row hash matches pinned boundary',()=>{
 const x=fixture();assert.equal(verifyPinnedRedisRecoverySnapshot(x.snapshot,x.boundary,evidence),x.snapshot);
});
test('source digest claim cannot hide changed row with same count',()=>{
 const x=fixture();x.snapshot.rows=[{id:'a',count:1},{id:'b',count:99}];
 assert.throws(()=>verifyPinnedRedisRecoverySnapshot(x.snapshot,x.boundary,evidence),/snapshot_digest_mismatch/);
});
test('missing completeness, revision mismatch and wrong digest claim block',()=>{
 const a=fixture();a.snapshot.complete=false;
 assert.throws(()=>verifyPinnedRedisRecoverySnapshot(a.snapshot,a.boundary,evidence),/revision_or_completeness_mismatch/);
 const b=fixture();b.snapshot.revision='244';
 assert.throws(()=>verifyPinnedRedisRecoverySnapshot(b.snapshot,b.boundary,evidence),/revision_or_completeness_mismatch/);
 const c=fixture();c.snapshot.digest='f'.repeat(64);
 assert.throws(()=>verifyPinnedRedisRecoverySnapshot(c.snapshot,c.boundary,evidence),/claimed_digest_mismatch/);
});
