import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { getFirestoreDb, initializeFirestoreIdentity } from '../server/firebase';
import { restoreBackupToEmulator } from './firestore-backup.mjs';
import { decryptBackup } from './protect-backup.mjs';

let db: ReturnType<typeof getFirestoreDb>;
try {
  const archivePath = process.argv[2];
  const passphrase = process.env.CD_BACKUP_PASSPHRASE;
  if (
    !archivePath || !path.isAbsolute(archivePath) || !archivePath.endsWith('.enc') ||
    !passphrase || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18082' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:19099' ||
    process.env.FIRESTORE_BACKEND_PROJECT_ID !== 'demo-cd-validation'
  ) {
    throw new Error('Parâmetros inválidos.');
  }
  const plaintext = decryptBackup(await readFile(archivePath), passphrase);
  let backup;
  try {
    backup = JSON.parse(plaintext.toString('utf8'));
  } finally {
    plaintext.fill(0);
  }
  await initializeFirestoreIdentity();
  db = getFirestoreDb();
  const collections = await restoreBackupToEmulator(db, backup);
  console.log(JSON.stringify({ status: 'emulator_restore_verified', collections }));
} catch {
  console.error('Restauração de ensaio interrompida. Verifique o arquivo, a frase secreta e o emulador exclusivo e vazio. Se houver gravação parcial, preserve a cópia e use um novo emulador vazio.');
  process.exitCode = 1;
} finally {
  if (db) {
    await terminate(db);
    await deleteApp(db.app);
  }
}
