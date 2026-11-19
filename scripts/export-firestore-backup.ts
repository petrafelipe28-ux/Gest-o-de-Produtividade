// Run only in the trusted server/admin environment, never in the browser.
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { deleteApp } from "firebase/app";
import { terminate } from "firebase/firestore";
import {
  getFirestoreDb,
  initializeFirestoreIdentity,
} from "../server/firebase";
import { captureBackup } from "./firestore-backup.mjs";
import { encryptBackup, writeNewBackupFile } from "./protect-backup.mjs";

let db: ReturnType<typeof getFirestoreDb>;
try {
  const destination = process.argv[2];
  if (
    !destination ||
    !path.isAbsolute(destination) ||
    !destination.endsWith(".enc") ||
    process.env.CD_BACKUP_MAINTENANCE_CONFIRMED !== "true" ||
    !process.env.CD_BACKUP_PASSPHRASE ||
    process.env.CD_BACKUP_PASSPHRASE.length < 24
  )
    throw Error();
  const supplied = path.resolve(destination);
  const parent = await realpath(path.dirname(supplied));
  const target = path.join(parent, path.basename(supplied));
  // Backups include authentication hashes and configuration. Never put them in the app tree.
  const relative = path.relative(process.cwd(), target);
  const directory = await lstat(parent);
  if (
    !relative.startsWith(".." + path.sep) ||
    !directory.isDirectory() ||
    (directory.mode & 0o077) !== 0
  )
    throw Error();
  const emulator = process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18082";
  if (!emulator && process.env.CD_BACKUP_ALLOW_PRODUCTION_READ !== "true")
    throw Error();
  // Refuse a reused name before spending Firestore reads. Publication also checks exclusively.
  const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (existing) throw Error();
  await initializeFirestoreIdentity();
  db = getFirestoreDb();
  const backup = await captureBackup(
    db,
    process.env.FIRESTORE_BACKEND_DATABASE_ID,
  );
  await writeNewBackupFile(
    target,
    encryptBackup(
      Buffer.from(JSON.stringify(backup)),
      process.env.CD_BACKUP_PASSPHRASE,
    ),
  );
  console.log(
    JSON.stringify({
      status: "encrypted_backup_created",
      createdAt: backup.createdAt,
      collections: Object.fromEntries(
        Object.entries(backup.collections).map(([name, g]: [string, any]) => [
          name,
          g.count,
        ]),
      ),
    }),
  );
} catch {
  console.error(
    "Backup não concluído. Verifique manutenção, identidade, diretório privado fora do projeto, arquivo .enc inédito e frase secreta de no mínimo 24 caracteres. Nenhum dado foi enviado a terceiros.",
  );
  process.exitCode = 1;
} finally {
  if (db) {
    await terminate(db);
    await deleteApp(db.app);
  }
}
