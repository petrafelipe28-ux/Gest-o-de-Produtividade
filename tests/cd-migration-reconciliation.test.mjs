import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcile,requireImportable,stable} from '../scripts/cd-migration-reconcile.mjs';
import {plan} from '../scripts/cd-migration-batch-plan.mjs';
import {executePlan,nextReservation,providerDay,measuredProviderBaseline} from '../scripts/cd-migration-executor.mjs';
import {migrationFixture,setFixtureReceipts,testMigrationReconciliation} from '../scripts/cd-migration-self-test.mjs';
import {spawnSync} from 'node:child_process';

test('all confirmed launches, original credentials, corrections and tombstones are preserved',testMigrationReconciliation);
test('oversized destination diagnostic reports collection and byte size without ID or payload',()=>{
 const secret='synthetic-payload-not-for-logs';
 assert.throws(
  ()=>plan([{collection:'config',id:'synthetic-secret-id',data:{payload:secret.repeat(30000)}}]),
  error=>error.message.startsWith('oversize_document:config:')&&!error.message.includes('synthetic-secret-id')&&!error.message.includes(secret),
 );
});
test('provisional scans remain explicitly pending with the original receipt, zero fabricated items',()=>{
 const {snapshot,rows}=migrationFixture();
 const pending={...rows[0],id:'pending',caixa:'1699999999',pedido:'',pedidoPendente:true,itens:0};
 setFixtureReceipts(snapshot,[{rows:[pending]}]);
 const result=requireImportable(reconcile(snapshot));
 assert.equal(result.summary.selectedLaunches,1);assert.equal(result.summary.provisional,1);assert.equal(result.summary.provisionalPreserved,1);
 assert.deepEqual(result.records.find(x=>x.collection==='lancamentos'&&x.id==='pending').data,pending);
 const receipt=result.records.find(x=>x.id==='confirmacao_lancamento_synthetic_receipt_0').data;
 assert.equal(receipt.migrationReceipt.rows[0].itens,0);assert.equal(receipt.fingerprint,'synthetic-fingerprint-0');
 pending.itens=5;setFixtureReceipts(snapshot,[{rows:[pending]}]);
 assert.throws(()=>requireImportable(reconcile(snapshot)),/reconciliation_blocked/);
});
test('collision, malformed receipt and conflicting operation times block ALL business writes',()=>{
 const {snapshot,rows}=migrationFixture();
 setFixtureReceipts(snapshot,[{rows:[{...rows[0],id:'collision'}]}]);
 assert.equal(reconcile(snapshot).summary.conflictIds,2);
 assert.throws(()=>requireImportable(reconcile(snapshot)),/reconciliation_blocked/);
 setFixtureReceipts(snapshot,[{rows:[],fingerprint:''}]);
 assert.throws(()=>requireImportable(reconcile(snapshot)),/reconciliation_blocked/);
 const time={id:'time',operadorId:'sep',timestampConfirmacao:'2026-12-01T12:00:00Z'};
 snapshot.strings['upstash:tempos_operacao']=JSON.stringify([time]);
 setFixtureReceipts(snapshot,[{rows:[],tempos:[{...time,timestampConfirmacao:'2026-12-01T13:00:00Z'}]}]);
 assert.throws(()=>requireImportable(reconcile(snapshot)),/reconciliation_blocked/);
});
test('an operator correction never authorizes replacing the original author',()=>{
 const {snapshot,rows}=migrationFixture();
 rows[0].autor='Original';
 const key=Object.keys(snapshot.partitions)[0],payload=JSON.stringify(rows);
 // Replace the fixture partition and its content-addressed manifest consistently.
 const {createHash}=process.getBuiltinModule('node:crypto');
 const nextKey=key.slice(0,key.lastIndexOf(':')+1)+createHash('sha256').update(payload).digest('hex');
 snapshot.partitions={[nextKey]:payload};snapshot.strings['upstash:lancamentos:months:v1']=JSON.stringify({version:1,parts:[{key:nextKey,count:1,month:'2026-12'}]});
 setFixtureReceipts(snapshot,[{rows:[{...rows[0],autor:'Other',separador_id:'other'}],correctedIds:[rows[0].id],firebaseCorrection:{originals:[rows[0]]}}]);
 assert.throws(()=>requireImportable(reconcile(snapshot)),/reconciliation_blocked/);
});
test('partition checksum, missing controls, changed scans and duplicate hash fields fail closed',()=>{
 const {snapshot}=migrationFixture();
 const broken=structuredClone(snapshot);broken.partitions[Object.keys(broken.partitions)[0]]+=' ';
 assert.throws(()=>reconcile(broken),/month_missing_or_invalid/);
 const missing=structuredClone(snapshot);delete missing.strings['upstash:metricas_controle'];
 assert.throws(()=>reconcile(missing),/control_missing/);
 const changed=structuredClone(snapshot);changed.hashes['upstash:lancamentos:contingencia:v1'].post[0]='2';
 assert.throws(()=>reconcile(changed),/source_hash_changed/);
 const duplicate=structuredClone(snapshot),j=duplicate.hashes['upstash:lancamentos:contingencia:v1'];
 j.entries=[['x','1'],['x','1']];j.countBefore=j.countAfter=2;
 assert.throws(()=>reconcile(duplicate),/source_hash_invalid/);
});
test('complete plans are deterministic, create-only and report every destination',()=>{
 const {snapshot}=migrationFixture(4001),a=requireImportable(reconcile(snapshot)),p=plan(a.records);
 assert.equal(p.documents,a.summary.documents);assert.equal(p.planId,plan([...a.records].reverse()).planId);
 assert(p.batches.every(b=>b.body.writes.every(w=>w.currentDocument.exists===false)));
 assert.equal(stable({b:1,a:2}),stable({a:2,b:1}));
});
test('persistent reservations keep Pacific day, independent execution limits and operational reserve',()=>{
 assert.equal(providerDay(new Date('2026-12-15T07:59:59Z')),'2026-12-14');
 assert.equal(providerDay(new Date('2026-12-15T08:00:00Z')),'2026-12-15');
 const request={reads:500,writes:300,readsBaseline:5000,writesBaseline:5500};
 const first=nextReservation(null,request,'2026-12-14'),second=nextReservation(first,request,'2026-12-14');
 assert.equal(second.writes,600);assert.equal(second.reads,1000);
 assert.equal(nextReservation({...first,deletes:37},request,'2026-12-14').deletes,37);
 assert.equal(nextReservation(first,{...request,writesBaseline:0},'2026-12-14').writesBaseline,first.writesBaseline);
 assert.equal(nextReservation(first,{...request,writesBaseline:first.writesBaseline+1},'2026-12-14').writesBaseline,first.writesBaseline+1);
 assert.throws(()=>nextReservation(first,request,'2026-12-15'),/budget_baseline_conflict/);
 assert.throws(()=>nextReservation(first,{...request,writes:10000},'2026-12-14'),/migration_budget_exhausted/);
 assert.throws(()=>nextReservation(null,{...request,writesBaseline:14900},'2026-12-14'),/migration_budget_exhausted/);
});
test('provider baseline rejects wrong project, stale/future timestamps and malformed counters',()=>{
 const now=Date.parse('2026-12-15T07:59:59Z'),day='2026-12-14';
 const env={CD_MIGRATION_FIRESTORE_BASELINE_PROJECT:'cd-produtividade',CD_MIGRATION_FIRESTORE_BASELINE_DAY:day,CD_MIGRATION_FIRESTORE_BASELINE_AT:'2026-12-15T07:57:00Z',CD_MIGRATION_FIRESTORE_READS_BASELINE:'123',CD_MIGRATION_FIRESTORE_WRITES_BASELINE:'45',CD_MIGRATION_FIRESTORE_DELETES_BASELINE:'6'};
 assert.deepEqual(measuredProviderBaseline(env,day,now),{readsBaseline:123,writesBaseline:45,deletesBaseline:6,measuredAt:'2026-12-15T07:57:00.000Z'});
 for(const patch of [
  {CD_MIGRATION_FIRESTORE_BASELINE_PROJECT:'wrong'},
  {CD_MIGRATION_FIRESTORE_BASELINE_DAY:'2026-12-15'},
  {CD_MIGRATION_FIRESTORE_BASELINE_AT:''},
  {CD_MIGRATION_FIRESTORE_BASELINE_AT:'2026-12-15T07:50:00Z'},
  {CD_MIGRATION_FIRESTORE_BASELINE_AT:'2026-12-15T08:01:00Z'},
  {CD_MIGRATION_FIRESTORE_READS_BASELINE:''},
  {CD_MIGRATION_FIRESTORE_READS_BASELINE:'1.0'},
  {CD_MIGRATION_FIRESTORE_WRITES_BASELINE:'1e3'},
  {CD_MIGRATION_FIRESTORE_DELETES_BASELINE:'-1'},
  {CD_MIGRATION_FIRESTORE_DELETES_BASELINE:'9007199254740992'},
 ])assert.throws(()=>measuredProviderBaseline({...env,...patch},day,now),/provider_baseline/);
 assert.throws(()=>measuredProviderBaseline(env,'2026-12-15',Date.parse('2026-12-15T08:01:00Z')),/provider_baseline/);
});
function executorFixture(){
 const {snapshot}=migrationFixture(502),p=plan(requireImportable(reconcile(snapshot)).records),docs=new Map();
 let commits=0,loseAck=true,badRead=false;const reservations=[];
 const decode=fields=>fields; // executor compares the injectable transport decoder
 const io={decode,reserve:async units=>reservations.push(units),getReceipt:async name=>{
  const f=docs.get(name)?.fields;if(!f)return null;
  if(f.offset)return {planId:f.planId.stringValue,offset:Number(f.offset.integerValue),checksum:f.checksum.stringValue,count:Number(f.count.integerValue)};
  return {planId:f.planId.stringValue,index:Number(f.index.integerValue),checksum:f.checksum.stringValue,count:Number(f.count.integerValue)};
 },commit:async body=>{
  for(const w of body.writes)if(docs.has(w.update.name))throw Error('exists');
  commits++;for(const w of body.writes)docs.set(w.update.name,structuredClone(w.update));
  if(loseAck){loseAck=false;throw Error('response_lost');}
  return {writeResults:body.writes.map(()=>({}))};
 },getDocuments:async names=>names.map(name=>badRead?{name,fields:{corrupted:{stringValue:'x'}}}:docs.get(name))};
 return {p,io,docs,reservations,get commits(){return commits;},corrupt(){badRead=true;}};
}
test('lost response, rerun and full readback produce no duplicates or overwrites',async()=>{
 const f=executorFixture(),first=await executePlan(f.p,f.io),commits=f.commits;
 assert.equal(first.verified,f.p.documents);assert.equal(first.authorityReady,false);
 const second=await executePlan(f.p,f.io);assert.equal(second.resumed,f.p.documents);assert.equal(f.commits,commits);
 assert.equal(f.docs.size,f.p.totalWrites);assert(f.reservations.every(x=>x.reads>=4));
 f.corrupt();await assert.rejects(executePlan(f.p,f.io),/destination_content_mismatch/);
});
test('bounded windows stop at receipt boundaries and verify only after every batch exists',async()=>{
 const f=executorFixture();const cap=f.p.batches[0].chargedWrites;
 const first=await executePlan(f.p,f.io,{maxNewWrites:cap});assert.equal(first.complete,false);assert.equal(first.verified,0);assert.equal(first.nextBatch,1);assert.equal(first.newWrites,cap);
 let result=first;let windows=1;
 while(!result.complete&&windows<10){result=await executePlan(f.p,f.io,{maxNewWrites:cap});windows++;}
 assert.equal(result.complete,true);assert.equal(result.verified,f.p.documents);assert.equal(f.docs.size,f.p.totalWrites);
 await assert.rejects(executePlan(f.p,f.io,{maxNewWrites:0}),/migration_window_invalid/);
});
test('segmented verification resumes from durable receipts and rejects a conflicting checkpoint',async()=>{
 const f=executorFixture(),original=f.io.commit;let loseVerification=true;
 f.io.commit=async body=>{const result=await original(body);if(loseVerification&&body.writes[0]?.update?.name.includes('/verify-')){loseVerification=false;throw Error('lost_response');}return result;};
 const options={maxNewWrites:9000,verificationCheckpoints:true,maxVerificationReads:200};
 let outcome=await executePlan(f.p,f.io,options);assert.equal(outcome.complete,false);assert.equal(outcome.verified,200);assert.equal(outcome.nextVerificationOffset,200);
 let windows=1;while(!outcome.complete&&windows<10){outcome=await executePlan(f.p,f.io,options);windows++;}
 assert.equal(outcome.complete,true);assert.equal(outcome.verified,f.p.documents);assert(windows>1);
 const entry=[...f.docs.entries()].find(([key])=>key.includes('/verify-'));
 entry[1].fields.checksum.stringValue='conflict';
 await assert.rejects(executePlan(f.p,f.io,options),/verification_receipt_conflict/);
});
test('failed durable reservation prevents the first business commit',async()=>{
 const f=executorFixture();f.io.reserve=async()=>{throw Error('quota');};
 await assert.rejects(executePlan(f.p,f.io),/quota/);assert.equal(f.commits,0);assert.equal(f.docs.size,0);
});
test('unresolved commit and foreign receipt stop without declaring success',async()=>{
 const f=executorFixture();f.io.commit=async()=>{throw Error('offline');};
 await assert.rejects(executePlan(f.p,f.io),/commit_uncertain/);
 const g=executorFixture();g.io.getReceipt=async()=>({planId:'other'});
 await assert.rejects(executePlan(g.p,g.io),/receipt_conflict/);assert.equal(g.commits,0);
});
test('CLI refuses missing authorization, pause and provider baselines before credentials or network',()=>{
 const run=(args,env)=>spawnSync(process.execPath,['scripts/cd-migration-operational-import.mjs',...args],{env,encoding:'utf8'});
 const absent=run(['--import'],{});assert.equal(absent.status,1);assert.match(absent.stderr,/authorization_required/);
 const active=run(['--import'],{CD_MIGRATION_CAPTURE_AUTHORIZED:'yes'});assert.equal(active.status,1);assert.match(active.stderr,/source_pause_required/);
 const noBudget=run(['--import'],{CD_MIGRATION_CAPTURE_AUTHORIZED:'yes',CD_MIGRATION_PAUSED:'yes'});assert.equal(noBudget.status,1);assert.match(noBudget.stderr,/provider_baseline_required/);
 const readonly=run(['--audit'],{CD_MIGRATION_CAPTURE_AUTHORIZED:'yes'});assert.equal(readonly.status,1);assert.match(readonly.stderr,/credentials_missing/);
});
