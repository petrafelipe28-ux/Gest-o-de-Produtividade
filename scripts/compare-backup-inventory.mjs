import { readFile } from 'node:fs/promises';

const collections = ['supervisores', 'separadores', 'caixas_base', 'lancamentos',
  'tempos_ociosos', 'tempos_operacao', 'produtos', 'reinicios_produtividade',
  'exclusoes_metricas_antigas', 'produtos_lote_recibos', 'produtos_auditoria',
  'lancamentos_confirmacao_indices', 'config'];

export function compareBackupInventory(local, reference) {
  const ids = rows => {
    if (!Array.isArray(rows)) return null;
    const map = new Set();
    let missingId = 0, repeatedId = 0;
    for (const row of rows) {
      const id = Array.isArray(row) ? row[0] : row?.id;
      if (typeof id !== 'string' || !id.trim()) missingId++;
      else if (map.has(id)) repeatedId++;
      else map.add(id);
    }
    return { map, missingId, repeatedId };
  };
  return Object.fromEntries(collections.filter(name => name in local || name in reference).map(name => {
    const left = ids(local[name]), right = ids(reference[name]);
    return [name, {
      local: left?.map.size ?? null, referencia: right?.map.size ?? null,
      semIdLocal: left?.missingId ?? null, semIdReferencia: right?.missingId ?? null,
      idsRepetidosLocal: left?.repeatedId ?? null, idsRepetidosReferencia: right?.repeatedId ?? null,
      ausentesNaReferencia: left && right ? [...left.map].filter(id => !right.map.has(id)).length : null
    }];
  }));
}

if (process.argv[1]?.endsWith('compare-backup-inventory.mjs')) {
  try {
    const [localPath, referencePath] = process.argv.slice(2);
    const [local, reference] = await Promise.all([localPath, referencePath].map(async file => JSON.parse(await readFile(file, 'utf8'))));
    console.log(JSON.stringify(compareBackupInventory(local, reference), null, 2));
  } catch {
    console.error('Não foi possível comparar os dois arquivos JSON. Nenhum registro foi enviado ou alterado.');
    process.exitCode = 1;
  }
}
