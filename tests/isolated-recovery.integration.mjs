import { encryptBackup, decryptBackup } from '../scripts/protect-backup.mjs';
import assert from 'node:assert/strict';
import { getFirestoreDb, initializeFirestoreIdentity, checkpointCaixasRestauradas } from '../server/firebase.ts';
import { getRedisClient } from '../server/redis.ts';
import { collection, getDocs, writeBatch, doc, terminate } from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { writeFile, readFile } from 'node:fs/promises';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18082');
const config = JSON.parse(await readFile('firebase-applet-config.json', 'utf8'));
assert.deepEqual(config, {projectId:'demo-cd-validation',apiKey:'demo-api-key'});
await initializeFirestoreIdentity();
const db = getFirestoreDb();
const fixturePassphrase = 'synthetic-recovery-fixture-only';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const groups = ['caixas_base', 'supervisores', 'separadores', 'lancamentos', 'produtos', 'config'];
async function readGroups() {
  return Object.fromEntries(await Promise.all(groups.map(async name =>
    [name, (await getDocs(collection(db, name))).docs.map(doc => [doc.id, doc.data()])])));
}
const fingerprints = data => Object.fromEntries(Object.entries(data).map(([name, docs]) =>
  [name, { count:docs.length, digest:hash(docs) }]));

try {
  if (process.env.VERIFY_RESTORE === '1') {
    const expected = JSON.parse(await readFile('expected-recovery.json','utf8'));
    const backup = JSON.parse(decryptBackup(await readFile('synthetic-backup.enc'), fixturePassphrase).toString('utf8'));
    assert.deepEqual(fingerprints(backup), expected);
    const empty = await readGroups();
    assert.ok(Object.values(empty).every(docs => docs.length === 0), 'Destination must be empty.');
    for (const name of groups) {
      const docs = backup[name];
      for (let start = 0; start < docs.length; start += 400) {
        const batch = writeBatch(db);
        for (const [id, data] of docs.slice(start, start + 400)) batch.set(doc(db, name, id), data);
        await batch.commit();
      }
    }
    assert.deepEqual(fingerprints(await readGroups()), expected);
    assert.equal(await checkpointCaixasRestauradas(backup.caixas_base.map(([id,data]) => ({id,...data}))), true);
    console.log('Emulator restore verified:', Object.fromEntries(Object.entries(expected).map(([name, info]) => [name, info.count])));
  } else {
    // Synthetic codes only; this process is pinned to the loopback emulator.
    for (let start = 0; start < 30000; start += 400) {
      const batch = writeBatch(db);
      for (let i = start; i < Math.min(start + 400, 30000); i++) {
        const code = String(7000000000 + i);
        batch.set(doc(db, 'caixas_base', 'cx_' + code), { caixa:code, pedido:'P-' + code, itens:1, data_captacao:'2026-11-13T12:00:00Z' });
      }
      await batch.commit();
    }
    const data = await readGroups();
    const snapshot = fingerprints(data);
    await writeFile('synthetic-backup.enc', encryptBackup(Buffer.from(JSON.stringify(data)), fixturePassphrase), { mode:0o600, flag:'wx' });
    assert.equal(snapshot.caixas_base.count, 30000);
    for (const group of groups.filter(x => x !== "lancamentos")) assert.ok(snapshot[group].count > 0, group);
    await writeFile('expected-recovery.json', JSON.stringify(snapshot), { mode:0o600 });
    console.log('Backup manifest prepared for 30,000 synthetic boxes.');
  }
} finally {
  await terminate(db);
  getRedisClient()?.disconnect();
}
