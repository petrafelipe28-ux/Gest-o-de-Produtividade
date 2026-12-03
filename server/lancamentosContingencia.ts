import type { Lancamento, TempoOperacao } from '../src/types';
import { getRedisClient } from './redis';
import { caixaAliases } from './caixaLookupIndex';

export const JOURNAL = 'upstash:lancamentos:contingencia:v1';
export type Identity = { id: string; fingerprint: string };
export type Receipt = { fingerprint: string; response: any; tempos: TempoOperacao[]; rows: Lancamento[] };
const fail = (msg: string) => Object.assign(new Error(msg), { statusCode: 503 });
function client() { const c = getRedisClient(); if (!c) throw fail('Upstash indisponível; lançamento não confirmado.'); return c; }
export function modoContingencia() { return process.env.LANCAMENTOS_CONTINGENCIA === 'true'; }
function parse(raw: string): Receipt {
  const r = JSON.parse(raw);
  if (!r || typeof r.fingerprint !== 'string' || !Array.isArray(r.rows) || !Array.isArray(r.tempos) || !r.response ||
      r.rows.some((x: Lancamento) => !x.id || !x.caixa || !x.separador_id) ||
      r.tempos.some((x: TempoOperacao) => !x.id || !x.operadorId)) throw fail('Diário de contingência inválido.');
  return r;
}
export async function readContingencia(identity: Identity): Promise<Receipt | null> {
  const raw = await client().hget(JOURNAL, 'r:' + identity.id);
  if (!raw) return null;
  const r = parse(raw);
  if (r.fingerprint !== identity.fingerprint) throw Object.assign(new Error('Identificador já usado para outro lote.'), { statusCode: 409 });
  return r;
}
export async function loadContingencia(): Promise<Receipt[]> {
  const fields = await client().hgetall(JOURNAL);
  return Object.entries(fields).filter(([k]) => k.startsWith('r:')).map(([,v]) => parse(v));
}
const COMMIT = `
local old = redis.call('HGET', KEYS[1], ARGV[1])
if old then return old end
local aliases = cjson.decode(ARGV[3])
for _, alias in ipairs(aliases) do
  if redis.call('HEXISTS', KEYS[1], alias) == 1 then return redis.error_reply('CONTINGENCIA_DUPLICADA') end
end
local fields = {ARGV[1], ARGV[2]}
for _, alias in ipairs(aliases) do table.insert(fields, alias); table.insert(fields, ARGV[1]) end
redis.call('HSET', KEYS[1], unpack(fields))
redis.call('PERSIST', KEYS[1])
return ARGV[2]`;
export async function commitContingencia(identity: Identity, rows: Lancamento[], response: any, tempos: TempoOperacao[]) {
  const aliases = [...new Set(rows.flatMap(row => [...caixaAliases(row.caixa), ...caixaAliases(row.pedido || '')]).map(k => 'a:' + k))];
  if (aliases.length > 3500) throw fail('Divida o lote de contingência em lotes menores.');
  const payload = JSON.stringify({ fingerprint: identity.fingerprint, rows, response, tempos });
  if (Buffer.byteLength(payload) > 750000) throw fail('Lote de contingência muito grande.');
  const raw = await client().eval(COMMIT, 1, JOURNAL, 'r:' + identity.id, payload, JSON.stringify(aliases));
  const r = parse(String(raw));
  if (r.fingerprint !== identity.fingerprint) throw Object.assign(new Error('Identificador já usado para outro lote.'), {statusCode:409});
  return r;
}
