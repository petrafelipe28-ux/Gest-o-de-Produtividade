import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridRedisCrossSourceAudit.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'redis-stub',setup(b){
 b.onLoad({filter:/server[\\/]redis\.ts$/},()=>({loader:'js',contents:'export function getRedisClient(){return {get:async()=>globalThis.__manifest,hget:async()=>globalThis.__revision}}'}));
 b.onLoad({filter:/server[\\/]hybridRedisCanonicalSource\.ts$/},()=>({loader:'js',contents:'export async function readCanonicalRedisHistory(){return globalThis.__canonical()}' }));
 b.onLoad({filter:/server[\\/]hybridHistoricalJournalSource\.ts$/},()=>({loader:'js',contents:'export async function readHistoricalJournalRows(){return globalThis.__journal()}' }));
}}]});
const {auditHybridRedisLaunchSources}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const canonical=(rows)=>({rows,count:rows.length,manifestDigest:'abc'});
const journal=(rows)=>({rows,revision:'243'});
globalThis.__revision='243';
test('cross-checks matching records and never certifies cutover',async()=>{
 globalThis.__manifest='manifest';globalThis.__canonical=async()=>canonical([{id:'a',data:'2026-12-01'}]);globalThis.__journal=async()=>journal([{id:'a',data:'2026-12-01'},{id:'b'}]);
 const r=await auditHybridRedisLaunchSources();assert.equal(r.overlappingCount,1);assert.equal(r.journalOnlyCount,1);assert.equal(r.cutoverCertified,false);assert.equal(r.completeHistoricalDatabase,false);
});
test('rejects inconsistent overlapping launch ID',async()=>{
 globalThis.__manifest='manifest';globalThis.__canonical=async()=>canonical([{id:'a',data:'2026-12-01'}]);globalThis.__journal=async()=>journal([{id:'a',data:'2026-12-02'}]);
 await assert.rejects(auditHybridRedisLaunchSources(),/canonical_journal_collision/);
});
test('fails when manifest changes during two-source scan',async()=>{
 globalThis.__manifest='before';globalThis.__canonical=async()=>{globalThis.__manifest='after';return canonical([])};globalThis.__journal=async()=>journal([]);
 await assert.rejects(auditHybridRedisLaunchSources(),/manifest_changed_across_sources/);
});
test('fails when journal changes after its own scan but before the canonical scan ends',async()=>{
 globalThis.__manifest='manifest';globalThis.__revision='243';
 globalThis.__canonical=async()=>{await Promise.resolve();globalThis.__revision='244';return canonical([])};
 globalThis.__journal=async()=>journal([]);
 await assert.rejects(auditHybridRedisLaunchSources(),/journal_changed_across_sources/);
 globalThis.__revision='243';
});
test('requires the journal revision observed by the outer fence',async()=>{
 globalThis.__manifest='manifest';globalThis.__revision='243';
 globalThis.__canonical=async()=>canonical([]);globalThis.__journal=async()=>({...journal([]),revision:'244'});
 await assert.rejects(auditHybridRedisLaunchSources(),/journal_changed_across_sources/);
 globalThis.__revision=null;
 await assert.rejects(auditHybridRedisLaunchSources(),/journal_revision_missing/);
 globalThis.__revision='243';
});
