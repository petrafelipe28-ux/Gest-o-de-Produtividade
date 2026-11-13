import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const magic = Buffer.from('CD-LOGISTICA-BACKUP-v1\n');
const derive = (passphrase, salt) => {
  if (typeof passphrase !== 'string' || passphrase.length < 24) {
    throw new Error('Use uma frase secreta exclusiva com pelo menos 24 caracteres.');
  }
  return scryptSync(passphrase, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
};

export function encryptBackup(plain, passphrase) {
  const salt = randomBytes(16), nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(passphrase, salt), nonce);
  cipher.setAAD(magic);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([magic, salt, nonce, cipher.getAuthTag(), encrypted]);
}

export function decryptBackup(payload, passphrase) {
  if (payload.length < magic.length + 44 || !payload.subarray(0, magic.length).equals(magic)) {
    throw new Error('Formato de backup inválido.');
  }
  const start = magic.length;
  const decipher = createDecipheriv('aes-256-gcm', derive(passphrase, payload.subarray(start, start + 16)), payload.subarray(start + 16, start + 28));
  decipher.setAAD(magic);
  decipher.setAuthTag(payload.subarray(start + 28, start + 44));
  return Buffer.concat([decipher.update(payload.subarray(start + 44)), decipher.final()]);
}

export async function protectBackupFile(operation, source, destination, passphrase) {
  if (!['encrypt', 'decrypt'].includes(operation) || !source || !destination) throw new Error('Uso: encrypt|decrypt origem destino');
  const input = await readFile(source);
  const output = operation === 'encrypt' ? encryptBackup(input, passphrase) : decryptBackup(input, passphrase);
  await writeFile(destination, output, { flag: 'wx', mode: 0o600 });
}
