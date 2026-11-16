import { protectBackupFile } from './protect-backup.mjs';

try {
  const [operation, source, destination] = process.argv.slice(2);
  await protectBackupFile(operation, source, destination, process.env.CD_BACKUP_PASSPHRASE);
  console.log('Arquivo gravado sem sobrescrever o original.');
} catch {
  console.error('Operação bloqueada. Confira os caminhos, o formato, a frase secreta e se o destino já existe.');
  process.exitCode = 1;
}
