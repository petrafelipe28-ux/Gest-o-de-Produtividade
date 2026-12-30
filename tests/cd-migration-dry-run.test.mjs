import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrationFixture,setFixtureReceipts} from '../scripts/cd-migration-self-test.mjs';
import {rehearseMigration} from '../scripts/cd-migration-dry-run.mjs';
import {encryptRawSnapshot} from '../scripts/cd-migration-raw-envelope.mjs';

test('reconciles corrections, removals, operation times and resets with idempotent simulated restart',async()=>{
 const {snapshot,rows}=migrationFixture(500);
 const time={id:'time-1',operadorId:'sep',timestampConfirmacao:'2026-12-01T12:00:00Z'};
 snapshot.strings['upstash:tempos_operacao']=JSON.stringify([time]);
 snapshot.strings['upstash:reinicios_produtividade']=JSON.stringify([{id:'reset-1',data:'2026-12-02T12:00:00Z'}]);
 setFixtureReceipts(snapshot,[{rows:[{...rows[0],separador_id:'other'}],correctedIds:[rows[0].id],tempos:[time]},{rows:[],removedRows:[rows[1]]}]);
 const original=structuredClone(snapshot),r=await rehearseMigration(snapshot,{maxNewWrites:250});
 assert.deepEqual(snapshot,original);assert.equal(r.status,'simulated_and_verified');
 assert.equal(r.summary.removed,1);assert.equal(r.summary.operationTimes,1);assert.equal(r.collections.reinicios_produtividade,1);
 assert.equal(r.collections.lancamentos,499);assert.equal(r.verified,r.documents);assert.equal(r.replayed,r.documents);
 assert(r.windows>1);assert.equal(r.networkRequests,0);assert.equal(r.productionWrites,0);assert.equal(r.authorityReady,false);
});
test('returns aggregate conflicts without simulating Firestore writes or leaking records',async()=>{
 const {snapshot,rows}=migrationFixture();
 setFixtureReceipts(snapshot,[{rows:[{...rows[0],itens:9,autor:'PRIVATE_VALUE'}],correctedIds:[rows[0].id]}]);
 const r=await rehearseMigration(snapshot);assert.equal(r.status,'blocked');assert.equal(r.reason,'reconciliation_blocked');
 assert(r.summary.conflictIds>0);assert.equal(r.productionWrites,0);assert(!JSON.stringify(r).includes('PRIVATE_VALUE'));
});
test('forensic capture remains audit-only and incomplete source fails closed',async()=>{
 const {snapshot}=migrationFixture();snapshot.format='raw-forensic-v1';
 snapshot.hashes['upstash:lancamentos:contingencia:v1']={entries:[],evidence:'captured_unverified',capturedRevision:'1'};
 const r=await rehearseMigration(snapshot);assert.equal(r.status,'blocked');assert.equal(r.reason,'forensic_snapshot_not_importable');
 delete snapshot.partitions[Object.keys(snapshot.partitions)[0]];
 await assert.rejects(rehearseMigration(snapshot),/month_missing_or_invalid/);
});
test('normalizes an actual raw capture format without inventing scan evidence',async()=>{
 const {snapshot}=migrationFixture();
 const raw={version:1,status:'raw-unreconciled',strings:snapshot.strings,partitions:snapshot.partitions,missing:[],hashes:{'upstash:lancamentos:contingencia:v1':{__revision:'1'}}};
 const r=await rehearseMigration(raw);assert.equal(r.status,'blocked');assert.equal(r.reason,'forensic_snapshot_not_importable');
 assert.equal(r.summary.forensic,true);assert.equal(r.sourceCompletenessVerified,false);
});
test('known excluded intervals block the smaller plan instead of disappearing silently',async()=>{
 const {snapshot}=migrationFixture();
 snapshot.hashes['cd:produtividade:intervalos-excluidos:v1']={entries:[['entry',JSON.stringify({id:'synthetic'})]],pre:[null,null],post:[null,null],countBefore:1,countAfter:1};
 const r=await rehearseMigration(snapshot);assert.equal(r.summary.excludedIntervalFields,1);
 assert.equal(r.status,'blocked');assert.equal(r.reason,'excluded_intervals_require_handoff');assert.equal(r.productionWrites,0);
});
test('window limits stop safely without an artificial progress claim',async()=>{
 const {snapshot}=migrationFixture(500);
 const r=await rehearseMigration(snapshot,{maxNewWrites:1,maxWindows:2});
 assert.equal(r.status,'incomplete');assert.equal(r.commits,0);assert.equal(r.nextBatch,0);
 await assert.rejects(rehearseMigration(snapshot,{maxNewWrites:0}),/invalid_window/);
});
test('CLI runs synthetic data and reads encrypted archive without exposing secret or paths',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cd-dry-run-test-'));
 try{
  const secret='synthetic-password-never-print-12345',file=join(dir,'archive.json');
  writeFileSync(file,JSON.stringify(encryptRawSnapshot(migrationFixture().snapshot,secret)));
  const run=(args,env={})=>spawnSync(process.execPath,['scripts/cd-migration-dry-run.mjs',...args],{encoding:'utf8',env:{...process.env,...env}});
  for(const result of [run(['--synthetic']),run(['--archive',file],{CD_MIGRATION_ARCHIVE_PASSWORD:secret})]){
   assert.equal(result.status,0,result.stderr);const body=JSON.parse(result.stdout);assert.equal(body.status,'simulated_and_verified');
   assert(!result.stdout.includes(secret));assert(!result.stdout.includes(file));assert(!result.stdout.includes('passwordHash'));
  }
  const bad=run(['--archive',file],{CD_MIGRATION_ARCHIVE_PASSWORD:'wrong-password-longer-than-24'});
  assert.equal(bad.status,1);assert.match(bad.stderr,/archive_unreadable_or_invalid/);assert(!bad.stderr.includes(file));
  const {snapshot}=migrationFixture(),raw={version:1,status:'raw-unreconciled',strings:snapshot.strings,partitions:snapshot.partitions,missing:[],hashes:{'upstash:lancamentos:contingencia:v1':{__revision:'1'}}};
  const rawFile=join(dir,'raw.json');writeFileSync(rawFile,JSON.stringify(encryptRawSnapshot(raw,secret)));
  const forensic=run(['--archive',rawFile],{CD_MIGRATION_ARCHIVE_PASSWORD:secret});
  assert.equal(forensic.status,2);assert.equal(JSON.parse(forensic.stdout).reason,'forensic_snapshot_not_importable');
  assert(!forensic.stdout.includes(rawFile));assert(!forensic.stdout.includes(secret));
  assert.equal(run(['--import']).status,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
