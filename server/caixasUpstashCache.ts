import type Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

// Chave exclusiva: nunca participa do TTL de listas, métricas ou estado antigo.
export const CAIXAS_DURABLE_KEY = 'base:caixas:v2';
export interface CaixasSnapshot { revision: string; items: any[]; complete?: boolean }

export async function readCaixasSnapshot(client: Redis): Promise<CaixasSnapshot | null> {
  const values = await client.hgetall(CAIXAS_DURABLE_KEY);
  if (!values.__revision) return null;
  const entries = Object.entries(values).filter(([key]) => key.startsWith('box:'));
  const invalid = { revision: values.__revision, items: [], complete: false };
  if (Number(values.__count) !== entries.length) return invalid;
  try {
    const items = entries.map(([key, value]) => {
      const item = JSON.parse(value);
      if (!item.id || !item.caixa || key !== `box:${item.id}`) throw Error('Cache incompleto');
      return item;
    });
    return { revision: values.__revision, items };
  } catch { return invalid; }
}

export async function publishCaixasSnapshot(client: Redis, snapshot: CaixasSnapshot, expectedRevision: string | null): Promise<boolean> {
  const temporary = `${CAIXAS_DURABLE_KEY}:staging:${randomUUID()}`;
  try {
    await client.hset(temporary, '__revision', snapshot.revision, '__count', String(snapshot.items.length));
    await client.expire(temporary, 600); // Só a montagem temporária expira.
    for (let offset = 0; offset < snapshot.items.length; offset += 100) {
      const fields = snapshot.items.slice(offset, offset + 100).flatMap(item => [`box:${item.id}`, JSON.stringify(item)]);
      if (fields.length) await client.hset(temporary, ...fields);
    }
    // Uma reconstrução antiga não pode substituir uma gravação mais recente.
    return Number(await client.eval(`
      local current = redis.call('HGET', KEYS[1], '__revision') or ''
      if current ~= ARGV[1] then return 0 end
      redis.call('RENAME', KEYS[2], KEYS[1])
      redis.call('PERSIST', KEYS[1])
      return 1
    `, 2, CAIXAS_DURABLE_KEY, temporary, expectedRevision || '')) === 1;
  } finally { await client.del(temporary).catch(() => {}); }
}

export async function patchCaixasSnapshot(client: Redis, before: string, after: string, items: any[], deletedIds: string[]): Promise<boolean> {
  // O patch só é válido sobre a versão exata que antecedeu a transação Firebase.
  return Number(await client.eval(`
    if redis.call('HGET', KEYS[1], '__revision') ~= ARGV[1] then return 0 end
    local items = cjson.decode(ARGV[3])
    for _, item in ipairs(items) do
      local field = 'box:' .. item.id
      local raw = redis.call('HGET', KEYS[1], field)
      local merged = raw and cjson.decode(raw) or {}
      for key, value in pairs(item) do merged[key] = value end
      redis.call('HSET', KEYS[1], field, cjson.encode(merged))
    end
    local deleted = cjson.decode(ARGV[4])
    for _, id in ipairs(deleted) do redis.call('HDEL', KEYS[1], 'box:' .. id) end
    redis.call('HSET', KEYS[1], '__revision', ARGV[2], '__count', redis.call('HLEN', KEYS[1]) - 2)
    redis.call('PERSIST', KEYS[1])
    return 1
  `, 1, CAIXAS_DURABLE_KEY, before, after, JSON.stringify(items), JSON.stringify(deletedIds))) === 1;
}
