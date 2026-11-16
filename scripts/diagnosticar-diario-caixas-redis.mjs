// Execute with Node 24 and the repository dependencies installed.
// Set REDIS_URL securely in the process environment. Never pass it as a command argument.
import Redis from 'ioredis';
import { CAIXAS_CHANGES_KEY, inspectConfirmedCaixas } from '../server/caixasConfirmedChanges.ts';

const durableKey = 'base:caixas:v2';
let client;
async function scanHash(key) {
  const records = Object.create(null);
  let cursor = '0';
  do {
    const [next, entries] = await client.hscan(key, cursor, 'COUNT', 500);
    for (let i = 0; i < entries.length; i += 2) records[entries[i]] = entries[i + 1];
    cursor = next;
  } while (cursor !== '0');
  return records;
}

try {
  const url = new URL(process.env.REDIS_URL || '');
  if (url.protocol !== 'rediss:' && !(url.protocol === 'redis:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) {
    throw Error('connection');
  }
  client = new Redis(url.toString(), {
    lazyConnect: true, connectTimeout: 8000, commandTimeout: 10000,
    maxRetriesPerRequest: 0, retryStrategy: () => null,
  });
  client.on('error', () => {});
  const type = await client.type(CAIXAS_CHANGES_KEY);
  if (type !== 'hash' && type !== 'none') {
    console.log(JSON.stringify({ status:'tipo_de_chave_inesperado' }));
    process.exitCode = 2;
  } else {
    const before = await client.hlen(CAIXAS_CHANGES_KEY);
    const rows = await scanHash(CAIXAS_CHANGES_KEY);
    const { counts, changes, invalid } = inspectConfirmedCaixas(rows);
    const report = { status: 'ok', diario: counts, invalidos: invalid };
    if (process.argv.includes('--compare-durable')) {
      const [revision, expected] = await client.hmget(durableKey, '__revision', '__count');
      const data = await scanHash(durableKey);
      const after = await client.hget(durableKey, '__revision');
      const byCode = new Map();
      let records = 0, invalidDurable = 0;
      for (const [field, raw] of Object.entries(data)) {
        if (!field.startsWith('box:')) continue;
        records++;
        try {
          const box = JSON.parse(raw);
          const code = String(box.caixa || '').trim().toUpperCase();
          if (!code || field !== 'box:' + box.id) throw Error('invalid');
          let items = byCode.get(code);
          if (!items) byCode.set(code, items = []);
          items.push(box);
        } catch { invalidDurable++; }
      }
      if (!revision || revision !== after || revision !== data.__revision || expected !== data.__count ||
          !expected || Number(expected) !== records || invalidDurable) {
        report.comparacao = { status:'cache_duravel_invalido_ou_em_atualizacao', registros:records, invalidos:invalidDurable };
      } else {
        const result = { status:'comparado_com_cache_duravel', inclusoesPresentes:0,
          inclusoesAusentesOuDivergentes:0, exclusoesRefletidas:0, exclusoesAindaPresentes:0, alteracoesSuperadas:0 };
        for (const { code, at, item } of changes.values()) {
          const found = byCode.get(code) || [];
          if (found.some(box => Date.parse(box.updatedAt) > Date.parse(at))) result.alteracoesSuperadas++;
          else if (item === null) {
            if (found.length) result.exclusoesAindaPresentes++; else result.exclusoesRefletidas++;
          } else if (found.some(box => box.id === item.id && String(box.pedido ?? '') === String(item.pedido ?? '') &&
                          Number(box.itens) === Number(item.itens) && Date.parse(box.updatedAt) >= Date.parse(at))) result.inclusoesPresentes++;
          else result.inclusoesAusentesOuDivergentes++;
        }
        report.comparacao = result;
      }
    }
    const after = await client.hlen(CAIXAS_CHANGES_KEY);
    if (before !== counts.total || before !== after) report.status = 'diario_em_atualizacao_repita_com_operacao_pausada';
    console.log(JSON.stringify(report, null, 2));
  }
} catch {
  console.error(JSON.stringify({status:'diagnostico_indisponivel_verifique_conexao_e_permissao_de_leitura'}));
  process.exitCode = 1;
} finally { client?.disconnect(); }
