import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const js = (await build({entryPoints:['server/firestoreIdentityLease.ts'],bundle:true,write:false,format:'esm',platform:'node'})).outputFiles[0].text;
const {createFirestoreIdentityLease}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

test('refresh is shared, leaves valid token usable on transient failure and recovers without a new operator login', async () => {
  let now=0, current=null, signIns=0, probes=0, refreshes=0, fail=false, expires=3600000;
  const user={uid:'technical-fixture',async getIdTokenResult(force){
    if(force){refreshes++;if(fail)throw Error('transient');expires=now+3600000;}
    return {expirationTime:new Date(expires).toISOString()};
  }};
  const lease=createFirestoreIdentityLease({uid:user.uid,now:()=>now,currentUser:()=>current,
    signIn:async()=>{signIns++;return current=user;},probe:async()=>{probes++;}});
  await lease.start();
  lease.stop();
  assert.equal(signIns,1);assert.equal(probes,1);assert.equal(lease.ready(),true);
  now=3400000;fail=true;
  await assert.rejects(lease.check());assert.equal(lease.ready(),true);
  now=3600000;assert.equal(lease.ready(),false);
  fail=false;
  await Promise.all([lease.check(),lease.check(),lease.check()]);
  assert.equal(refreshes,2);assert.equal(probes,2);assert.equal(lease.ready(),true);
  current=null;assert.equal(lease.ready(),false);
  await lease.check();assert.equal(signIns,2);assert.equal(probes,3);
});

test('wrong UID and denied startup probe do not mark the server ready',async()=>{
  const fixture={uid:'actual',getIdTokenResult:async()=>({expirationTime:new Date(Date.now()+100000).toISOString()})};
  for(const uid of ['wrong','actual']){
    let current=null;
    const lease=createFirestoreIdentityLease({uid,currentUser:()=>current,signIn:async()=>current=fixture,probe:async()=>{throw Error('access denied')}});
    await assert.rejects(lease.start());assert.equal(lease.ready(),false);
  }
});

test('logs the first failed identity operation without exposing Firebase payloads', async () => {
  const cases = [
    ['auth_sign_in', {code:'auth/configuration-not-found',message:'synthetic secret'}, 'auth/configuration-not-found'],
    ['auth_sign_in', {code:'auth/requests-from-referer-<empty>-are-blocked.',message:'synthetic secret'}, 'api_key_referrer_blocked'],
    ['auth_sign_in', {code:'auth/invalid-credential',message:'synthetic secret'}, 'auth/invalid-credential'],
    ['auth_uid', null, 'firebase_uid_mismatch'],
    ['auth_token', {code:'auth/user-token-expired',customData:{token:'synthetic secret'}}, 'auth/user-token-expired'],
    ['firestore_revision_read', {code:'permission-denied',message:'synthetic secret'}, 'permission-denied'],
  ];
  for(const [step, fault, reason] of cases) {
    const events=[];let current=null;
    const fixture={uid:'actual',getIdTokenResult:async()=>{
      if(step==='auth_token') throw fault;
      return {expirationTime:new Date(Date.now()+100000).toISOString()};
    }};
    const lease=createFirestoreIdentityLease({uid:step==='auth_uid'?'wrong':'actual',currentUser:()=>current,
      signIn:async()=>{if(step==='auth_sign_in')throw fault;return current=fixture;},
      probe:async()=>{if(step==='firestore_revision_read') throw fault;},logStartup:event=>events.push(event)});
    await assert.rejects(lease.start(),{step,reason});
    assert.equal(lease.ready(),false);
    const failed=events.at(-1);
    assert.equal(failed.step,step);assert.equal(failed.result,'failed');assert.equal(failed.reason,reason);
    assert.doesNotMatch(JSON.stringify(events),/synthetic secret|referer-<empty>/);
  }
});
