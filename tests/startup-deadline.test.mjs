import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const js = (await build({stdin:{contents:"export * from './server/startup'; export * from './server/firestoreIdentityDiagnostics';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'})).outputFiles[0].text;
const {runStartupStage,runFirebaseIdentityStep,OperationalRecoveryGate,requireOperationalStartup}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

test('a hung dependency fails startup and reports a safe timeout', async () => {
  const events = [];
  await assert.rejects(runStartupStage('database_recovery', 15, () => new Promise(() => {}), e => events.push(e)), /boot_deadline/);
  assert.deepEqual(events.map(e => e.result), ['start','timeout']);
  assert.ok(events.every(e => Number.isFinite(e.rssMiB)));
});
test('startup logs never serialize the dependency error', async () => {
  const events = [];
  await assert.rejects(runStartupStage('redis_ping', 500, async () => { throw Error('synthetic-private'); }, e => events.push(e)));
  assert.deepEqual(events.map(e => e.result), ['start','failed']);
  assert.doesNotMatch(JSON.stringify(events), /synthetic-private/);
  assert.equal(await runStartupStage('redis_ping', 500, async () => 'PONG', e => events.push(e)), 'PONG');
});

test('safe diagnostics distinguish SDK, persistence and API key failures', async () => {
  for (const [step,error,reason] of [
    ['auth_sdk_load',{code:'ERR_MODULE_NOT_FOUND',message:'private path'},'ERR_MODULE_NOT_FOUND'],
    ['auth_persistence',{code:'auth/unsupported-persistence-type',message:'private path'},'auth/unsupported-persistence-type'],
    ['auth_sign_in',{code:'auth/api-key-service-blocked',message:'API_KEY_SERVICE_BLOCKED private path'},'api_key_service_blocked'],
    ['auth_sign_in',{code:'auth/requests-from-ip-address-192.0.2.90-are-blocked.',message:'private path'},'api_key_ip_blocked'],
  ]) {
    const events=[];
    const log=e=>events.push(e);
    await assert.rejects(runStartupStage('firebase_identity',500,
      ()=>runFirebaseIdentityStep(step,()=>{throw error;},log),log));
    assert.equal(events.at(-1).step,step);
    assert.equal(events.at(-1).reason,reason);
    assert.doesNotMatch(JSON.stringify(events),/private path|192\.0\.2\.90/);
  }
});

test('recovery failure keeps access closed; later verified recovery opens once',async()=>{
 const gate=new OperationalRecoveryGate();
 assert.equal(gate.ready(),false);
 assert.equal(await gate.attempt(async()=>false),false);
 assert.equal(gate.ready(),false);
 assert.equal(await gate.attempt(async()=>{throw Error('quota')}),false);
 assert.equal(gate.ready(),false);
 assert.equal(await gate.attempt(async()=>true),true);
 assert.equal(gate.ready(),true);
 assert.equal(await gate.attempt(async()=>{throw Error('must not rerun')}),true);
});
test('recovery cannot overlap an in-flight or stalled database attempt',async()=>{
 const gate=new OperationalRecoveryGate();let finish,calls=0;
 const a=gate.attempt(()=>{calls++;return new Promise(resolve=>finish=resolve)});
 const b=gate.attempt(async()=>{calls++;return true});
 assert.equal(a,b);await Promise.resolve();assert.equal(calls,1);assert.equal(gate.ready(),false);
 finish(false);assert.equal(await b,false);assert.equal(gate.ready(),false);
});

test('Redis-primary listener waits until operational recovery succeeds',async()=>{
 const events=[];const gate=new OperationalRecoveryGate();let finish;
 const boot=requireOperationalStartup(()=>gate.attempt(()=>new Promise(resolve=>finish=resolve))).then(()=>events.push('listen'));
 await Promise.resolve();assert.deepEqual(events,[]);assert.equal(gate.ready(),false);
 finish(true);await boot;assert.equal(gate.ready(),true);assert.deepEqual(events,['listen']);
});
test('startup retries once without opening listener on persistent failure',async()=>{
 let attempts=0,pauses=0,opened=false;
 await assert.rejects(requireOperationalStartup(async()=>{attempts++;return false;},async()=>{pauses++;}).then(()=>{opened=true}),/recovery_incomplete/);
 assert.equal(attempts,2);assert.equal(pauses,1);assert.equal(opened,false);
});
