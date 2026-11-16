import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runStartupStage} from '../server/startup.ts';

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
