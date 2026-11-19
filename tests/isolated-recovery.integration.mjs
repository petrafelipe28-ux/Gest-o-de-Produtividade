import { captureBackup, restoreBackupToEmulator, validateBackup } from '../scripts/firestore-backup.mjs';
import { decryptBackup } from '../scripts/protect-backup.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getFirestoreDb, initializeFirestoreIdentity, checkpointCaixasRestauradas } from '../server/firebase.ts';
import { getRedisClient } from '../server/redis.ts';
import { writeBatch, doc, terminate, Timestamp, GeoPoint, Bytes, setDoc } from 'firebase/firestore';
import { writeFile, readFile } from 'node:fs/promises';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18082');
const config = JSON.parse(await readFile('firebase-applet-config.json', 'utf8'));
assert.deepEqual(config, {projectId:'demo-cd-validation',apiKey:'demo-api-key'});
await initializeFirestoreIdentity();
const db = getFirestoreDb();
const fixturePassphrase = 'synthetic-recovery-fixture-only';
const encryptedPath = path.resolve('../synthetic-backup.enc');
const readArchive = async () => JSON.parse(decryptBackup(await readFile(encryptedPath), fixturePassphrase).toString('utf8'));
const runBackupCommand = async (script, env = {}) => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--import', fileURLToPath(new URL('../node_modules/tsx/dist/loader.mjs', import.meta.url)),
    fileURLToPath(new URL(`../scripts/${script}`, import.meta.url)), encryptedPath,
  ], {
    env: { ...process.env, CD_BACKUP_PASSPHRASE: fixturePassphrase, ...env },
    timeout: 300_000,
  });
  assert.doesNotMatch(stdout, /Conexão.*Redis/);
  return stdout;
};

try {
  if (process.env.VERIFY_RESTORE === '1') {
    const expected = JSON.parse(await readFile('expected-recovery.json','utf8'));
    const backup = await readArchive();
    assert.match(await runBackupCommand('restore-firestore-backup.ts'), /emulator_restore_verified/);
    const decoded = validateBackup(backup, db);
    const values = decoded.config.find(([id]) => id === 'typed-backup-fixture')[1];
    assert.ok(values.at instanceof Timestamp);
    // Firestore storage truncates timestamps to microseconds; preserve the value actually read.
    assert.equal(values.at.nanoseconds, 123456000);
    assert.ok(values.position instanceof GeoPoint);
    assert.ok(values.bytes instanceof Bytes);
    assert.equal(values.reference.path, 'config/fixture');
    const actual = await captureBackup(db);
    assert.deepEqual(Object.fromEntries(Object.entries(actual.collections).map(([name,g]) => [name,{count:g.count,digest:g.sha256}])),expected);
    assert.equal(await checkpointCaixasRestauradas(decoded.caixas_base.map(([id,data]) => ({id,...data}))), true);
    await assert.rejects(restoreBackupToEmulator(db,backup), /Destino não está vazio/);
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
    await setDoc(doc(db,'config','typed-backup-fixture'), {
      at:new Timestamp(1700000000,123456789), position:new GeoPoint(-23.55,-46.63),
      bytes:Bytes.fromUint8Array(new Uint8Array([0,255,10])), reference:doc(db,'config','fixture'),
      nested:{type:'timestamp', values:[null, true, 'synthetic']}, unusual:[NaN,Infinity,-Infinity]
    });
    console.log('30,000 synthetic boxes written; capturing full backup.');
    assert.match(await runBackupCommand('export-firestore-backup.ts', { CD_BACKUP_MAINTENANCE_CONFIRMED: 'true' }), /encrypted_backup_created/);
    const data = await readArchive();
    const snapshot = Object.fromEntries(Object.entries(data.collections).map(([name,g]) => [name,{count:g.count,digest:g.sha256}]));
    assert.equal(snapshot.caixas_base.count, 30000);
    assert.equal(Object.keys(snapshot).length, 14);
    for (const group of ['supervisores','separadores','produtos','config']) assert.ok(snapshot[group].count > 0, group);
    await writeFile('expected-recovery.json', JSON.stringify(snapshot), { mode:0o600 });
    console.log('Backup manifest prepared for 30,000 synthetic boxes.');
  }
} finally {
  await terminate(db);
  if (process.env.VERIFY_RESTORE === '1') getRedisClient()?.disconnect();
}
