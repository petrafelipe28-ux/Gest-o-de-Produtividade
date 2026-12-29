import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridBoundary.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {prepareHybridBoundary,activateHybridBoundary}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const evidence=()=>({
 version:1,source:{journalRevision:'243',receiptCount:127,frozenAt:'2026-12-23T12:00:00Z',digest:'a'.repeat(64)},
 destination:{project:'cd-produtividade',database:'(default)',verifiedAt:'2026-12-23T12:01:00Z',canonicalBoxes:true,canonicalUsers:true},
 boundary:{id:'b'.repeat(64),sourceRevision:'243',activatedAt:'2026-12-23T12:03:00Z',durable:true},
 replay:{tested:true,restartTested:true,duplicateTested:true},
 historical:{checkpointStore:'firestore',reconcilerVersion:'v1',dryRunPassed:true},
 quota:{verified:true,reservedWrites:300,estimatedWrites:200}
});
function memory(){
 let value;let writes=0;
 const tx={get:async()=>({exists:()=>value!==undefined,data:()=>value}),
 set:(_ref,v)=>{value=structuredClone(v);writes++;}};
 return {tx,get:()=>value,writes:()=>writes};
}
const guards={dualReadPathVerified:true,writerFenced:true,recoveryTested:true};
test('prepare persists marker but never activates authority',async()=>{
 const m=memory();const result=await prepareHybridBoundary(m.tx,'boundary',evidence(),'2026-12-23T12:02:00Z');
 assert.equal(result.boundary.state,'prepared');assert.equal(m.get().activatedAt,null);
 assert.equal(m.writes(),1);
 const replay=await prepareHybridBoundary(m.tx,'boundary',evidence(),'2026-12-23T12:02:30Z');
 assert.equal(replay.replayed,true);assert.equal(m.writes(),1);
});
test('activation requires a prepared marker and all independent runtime guards',async()=>{
 const m=memory();
 await assert.rejects(activateHybridBoundary(m.tx,'boundary',evidence(),guards),/boundary_not_prepared/);
 await prepareHybridBoundary(m.tx,'boundary',evidence(),'2026-12-23T12:02:00Z');
 await assert.rejects(activateHybridBoundary(m.tx,'boundary',evidence(),{...guards,dualReadPathVerified:false}),/runtime_guards_missing/);
 assert.equal(m.get().state,'prepared');
 const activated=await activateHybridBoundary(m.tx,'boundary',evidence(),guards);
 assert.equal(activated.boundary.state,'active');assert.equal(m.writes(),2);
 const replay=await activateHybridBoundary(m.tx,'boundary',evidence(),guards);
 assert.equal(replay.replayed,true);assert.equal(m.writes(),2);
});
test('revised source cannot reuse a prepared marker',async()=>{
 const m=memory();await prepareHybridBoundary(m.tx,'boundary',evidence(),'2026-12-23T12:02:00Z');
 const changed=evidence();changed.source.digest='c'.repeat(64);
 await assert.rejects(activateHybridBoundary(m.tx,'boundary',changed,guards),/boundary_conflict/);
 assert.equal(m.get().state,'prepared');
});
test('changed evidence cannot silently reuse a prepared marker',async()=>{
 const m=memory();await prepareHybridBoundary(m.tx,'boundary',evidence(),'2026-12-23T12:02:00Z');
 const changed=evidence();changed.quota.reservedWrites++;
 await assert.rejects(prepareHybridBoundary(m.tx,'boundary',changed,'2026-12-23T12:02:30Z'),/boundary_conflict/);
});
test('activation timestamp must follow preparation',async()=>{
 const m=memory();await prepareHybridBoundary(m.tx,'boundary',evidence(),'2026-12-23T12:04:00Z');
 await assert.rejects(activateHybridBoundary(m.tx,'boundary',evidence(),guards),/activation_before_preparation/);
 assert.equal(m.get().state,'prepared');
});
