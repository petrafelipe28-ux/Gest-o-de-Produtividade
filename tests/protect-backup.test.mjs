import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { protectBackupFile } from '../scripts/protect-backup.mjs';

test('backup encryption restores exact bytes; tampering, wrong password and overwrite are rejected', async t => {
  const dir = await mkdtemp(path.join(process.cwd(), 'tests', '.backup-test-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const file = name => path.join(dir,name);
  const key = 'synthetic-test-secret-unique';
  const fixture = Buffer.from(JSON.stringify({ caixas_base:[{id:'fixture'}] }));
  await writeFile(file('original'), fixture);
  await protectBackupFile('encrypt', file('original'), file('backup'), key);
  await protectBackupFile('decrypt', file('backup'), file('restored'), key);
  assert.deepEqual(await readFile(file('restored')), fixture);
  await assert.rejects(protectBackupFile('decrypt', file('backup'), file('original'), key), {code:'EEXIST'});
  await assert.rejects(protectBackupFile('decrypt', file('backup'), file('wrong'), 'different-synthetic-test-secret'));
  const changed = await readFile(file('backup'));
  changed[changed.length - 1] ^= 1;
  await writeFile(file('changed'), changed);
  await assert.rejects(protectBackupFile('decrypt', file('changed'), file('tampered'), key));
  for (const target of ['wrong','tampered']) await assert.rejects(readFile(file(target)), {code:'ENOENT'});
});
