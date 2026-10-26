import fs from 'node:fs';
import path from 'node:path';
import { auditRawBackup } from './deduplicate-caixas.mjs';

// Somente auditoria offline: este comando não importa Firebase/Redis e nunca publica.
const inputPath = process.argv[2];
if (!inputPath || !fs.existsSync(inputPath)) {
  console.error('Backup bruto não encontrado. Nenhuma consulta ao Firebase ou publicação foi realizada. Uso: node --import tsx scripts/consolidate_caixas.ts CAMINHO_BACKUP_BRUTO DIRETORIO_NOVO');
  process.exitCode = 1;
} else {
  try {
    const audit = auditRawBackup(JSON.parse(fs.readFileSync(inputPath, 'utf8')));
    const destination = process.argv[3] || path.join(process.cwd(), 'data', 'auditoria-' + Date.now());
    fs.mkdirSync(destination, { recursive: false });
    fs.writeFileSync(path.join(destination, 'audit.json'), JSON.stringify(audit, null, 2), { flag: 'wx' });
    console.log(JSON.stringify(audit.summary, null, 2));
    console.log('Auditoria local salva. A publicação permanece bloqueada até validar consistência e alterações posteriores.');
    if (audit.conflicts.length) process.exitCode = 2;
  } catch (error: any) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
