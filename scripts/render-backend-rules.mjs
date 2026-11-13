import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

try {
  const [uid, destination] = process.argv.slice(2);
  if (!uid || uid === 'cd-emulator-backend' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !destination) throw Error();
  const source = fileURLToPath(new URL('../security/firestore.identity.candidate.rules', import.meta.url));
  const template = await readFile(source,'utf8');
  const marker = "'cd-emulator-backend'";
  if (template.split(marker).length !== 2) throw Error();
  await writeFile(destination, template.replace(marker, "'" + uid + "'"), {flag:'wx',mode:0o600});
  console.log('Arquivo para revisão gerado localmente. Nenhuma regra foi publicada.');
} catch {
  console.error('Uso: node scripts/render-backend-rules.mjs UID caminho-novo.rules');
  process.exitCode = 1;
}
