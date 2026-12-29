import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridCutoverPreflight.ts'],bundle:true,platform:'node',format:'esm',write:false});
const source=compiled.outputFiles[0].text;
const {inspectHybridCutover,requireHybridCutover}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const evidence=()=>({
 version:1,source:{journalRevision:'243',receiptCount:127,frozenAt:'2026-12-23T12:00:00Z',digest:'a'.repeat(64)},
 destination:{project:'cd-produtividade',database:'(default)',verifiedAt:'2026-12-23T12:01:00Z',canonicalBoxes:true,canonicalUsers:true},
 boundary:{id:'b'.repeat(64),sourceRevision:'243',activatedAt:'2026-12-23T12:02:00Z',durable:true},
 replay:{tested:true,restartTested:true,duplicateTested:true},
 historical:{checkpointStore:'firestore',reconcilerVersion:'v1',dryRunPassed:true},
 quota:{verified:true,reservedWrites:300,estimatedWrites:200}
});
test('no evidence blocks activation',()=>assert.throws(()=>requireHybridCutover(null),/HYBRID_CUTOVER_BLOCKED/));
test('complete synthetic evidence validates schema only',()=>assert.equal(inspectHybridCutover(evidence()).ready,true));
test('wrong project blocks activation',()=>{const e=evidence();e.destination.project='wrong';assert.deepEqual(inspectHybridCutover(e).blockers,['destination_unverified']);});
test('unfrozen or divergent revision blocks activation',()=>{const e=evidence();e.boundary.sourceRevision='242';assert.ok(inspectHybridCutover(e).blockers.includes('boundary_not_durable'));});
test('missing restart proof blocks activation',()=>{const e=evidence();e.replay.restartTested=false;assert.ok(inspectHybridCutover(e).blockers.includes('replay_unverified'));});
test('quota exhaustion blocks activation',()=>{const e=evidence();e.quota.reservedWrites=199;assert.ok(inspectHybridCutover(e).blockers.includes('quota_unverified'));});
test('redis primary conflicts with cutover',()=>assert.ok(inspectHybridCutover(evidence(),{REDIS_PRIMARY_TEMPORARY:'true'}).blockers.includes('redis_still_primary')));
test('boundary cannot precede source freeze',()=>{const e=evidence();e.boundary.activatedAt='2026-12-23T11:00:00Z';assert.ok(inspectHybridCutover(e).blockers.includes('boundary_before_freeze'));});
