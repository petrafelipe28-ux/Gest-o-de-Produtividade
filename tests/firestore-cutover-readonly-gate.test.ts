import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('cutover gate rejects missing Redis credentials before any external reads',()=>{
 const env={...process.env};
 delete env.UPSTASH_REDIS_REST_URL;
 delete env.UPSTASH_REDIS_REST_TOKEN;
 const result=spawnSync(process.execPath,['--import','tsx','scripts/firestore-cutover-readonly-gate.ts'],{
  env,encoding:'utf8',timeout:20000
 });
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/REDIS_CREDENTIALS_REQUIRED_LOCALLY/);
 assert.doesNotMatch(result.stdout,/CUTOVER_READ_ONLY_GATE_PASSED/);
});
test('cutover gate refuses command-line flags that could change mode',()=>{
 const result=spawnSync(process.execPath,['--import','tsx','scripts/firestore-cutover-readonly-gate.ts','--stage'],{
  env:process.env,encoding:'utf8',timeout:20000
 });
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/READ_ONLY_NO_ARGUMENTS/);
});
