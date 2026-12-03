import type { Lancamento, TempoOperacao } from '../src/types';
import { getRedisClient } from './redis';
import { caixaAliases } from './caixaLookupIndex';

export const JOURNAL = 'upstash:lancamentos:contingencia:v1';
export type Identity = { id: string; fingerprint: string };
export type Receipt = { fingerprint: string; response: any; tempos: TempoOperacao[]; rows: Lancamento[]; correctedIds?: string[] };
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


// Administrative correction of existing journal rows. Preserve original receipts, fingerprints,
// alias indexes and historical timing records; atomically update only the affected receipts.
const CORRECT = "for i=1,#ARGV-2,3 do if redis.call('HGET',KEYS[1],ARGV[i]) ~= ARGV[i+1] then return redis.error_reply('CONTINGENCIA_MODIFICADA') end end if redis.call('HEXISTS',KEYS[1],ARGV[#ARGV-1]) == 1 then return redis.error_reply('CORRECAO_JA_REGISTRADA') end for i=1,#ARGV-2,3 do redis.call('HSET',KEYS[1],ARGV[i],ARGV[i+2]) end redis.call('HSET',KEYS[1],ARGV[#ARGV-1],ARGV[#ARGV]) redis.call('PERSIST',KEYS[1]) return 1";
export async function corrigirSeparadorContingencia(id: string, selected: Lancamento[], from: {id:string; nome:string}, to: {id:string; nome:string}) {
  const c = client();
  const fields = await c.hgetall(JOURNAL);
  const auditKey = 'c:' + id;
  const wanted = new Map(selected.map(row => [row.id,row]));
  if (wanted.size !== 31 || from.id === to.id) throw fail('Correção administrativa inválida.');
  const prior = fields[auditKey] ? JSON.parse(fields[auditKey]) : null;
  if (prior && (prior.from !== from.id || prior.to !== to.id || JSON.stringify(prior.ids) !== JSON.stringify([...wanted.keys()].sort()))) throw fail('Correção anterior divergente.');
  const found = new Map<string,Lancamento>();
  const args: string[] = [];
  let changed = 0;
  const now = new Date().toISOString();
  for (const [field,raw] of Object.entries(fields)) {
    if (!field.startsWith('r:')) continue;
    const receipt = parse(raw);
    const replacements = new Map<string,Lancamento>();
    for (const row of receipt.rows) {
      const expected = wanted.get(row.id);
      if (!expected) continue;
      if (found.has(row.id) || row.caixa !== expected.caixa || row.pedido !== expected.pedido || ![from.id,to.id].includes(row.separador_id)) throw fail('Conflito no diário para caixa '+expected.caixa);
      if (row.separador_id === to.id && !prior) throw fail('Atribuição já alterada sem comprovante de correção.');
      const next = row.separador_id === from.id ? {...row,separador_id:to.id,separador_nome:to.nome,updatedAt:now} : row;
      found.set(row.id,next);
      if (next !== row) { replacements.set(row.id,next); changed++; }
    }
    if (!replacements.size) continue;
    if (!Array.isArray(receipt.response.lancamentos) || [...replacements.keys()].some(key=>!receipt.response.lancamentos.some((l:Lancamento)=>l.id===key))) throw fail('Comprovante de lote inconsistente.');
    receipt.rows = receipt.rows.map(row=>replacements.get(row.id)||row);
    receipt.response = {...receipt.response,lancamentos:receipt.response.lancamentos.map((row:Lancamento)=>replacements.get(row.id)||row)};
    receipt.correctedIds = [...new Set([...(receipt.correctedIds||[]),...replacements.keys()])];
    args.push(field,raw,JSON.stringify(receipt));
  }
  if (found.size !== wanted.size) throw fail('Nem todas as caixas foram localizadas no diário; nenhuma alteração aplicada.');
  if (prior) {
    if (changed) throw fail('Correção anterior inconsistente.');
    return {rows:[...found.values()],changed:0,replayed:true};
  }
  if (changed !== wanted.size) throw fail('Correção incompleta.');
  const audit = JSON.stringify({from:from.id,to:to.id,ids:[...wanted.keys()].sort(),at:now});
  const result = await c.eval(CORRECT,1,JOURNAL,...args,auditKey,audit);
  if (Number(result)!==1) throw fail('Correção não confirmada.');
  return {rows:[...found.values()],changed,replayed:false};
}
