export const CAIXAS_CHANGES_KEY = 'upstash:caixas_base:confirmed_changes:v1';

// Uma única chave: atualizações de códigos distintos não sobrescrevem umas às outras.
export const APPLY_CAIXAS_CHANGES = `
local changes = cjson.decode(ARGV[1])
for _, change in ipairs(changes) do
  local previous = redis.call('HGET', KEYS[1], change.code)
  if previous then
    local old = cjson.decode(previous)
    if old.at > change.at then
      return redis.error_reply('STALE_CAIXA_CHANGE')
    end
  end
end
for _, change in ipairs(changes) do
  redis.call('HSET', KEYS[1], change.code, cjson.encode(change))
end
redis.call('PERSIST', KEYS[1])
return #changes
`;

export function mergeConfirmedCaixas(base: any[], rawChanges: string[]): any[] {
  const byCode = new Map(base.filter(x => x?.caixa).map(x => [String(x.caixa).trim().toUpperCase(), x]));
  for (const raw of rawChanges) {
    const change = JSON.parse(raw);
    if (!change.code || !Number.isFinite(Date.parse(change.at)) ||
        (change.item !== null && (!change.item?.id || String(change.item.caixa).trim().toUpperCase() !== change.code))) {
      throw new Error('Registro inválido nas alterações persistentes de caixas.');
    }
    const current = byCode.get(change.code);
    if (current?.updatedAt && Date.parse(current.updatedAt) > Date.parse(change.at)) continue;
    if (change.item === null) byCode.delete(change.code);
    else byCode.set(change.code, change.item);
  }
  return [...byCode.values()];
}

export async function persistConfirmedCaixas(client: any, items: any[], deleted: any[] = []): Promise<void> {
  if (!client) throw new Error('Firebase gravou os dados, mas o Upstash está indisponível. Sincronização pendente; tente novamente.');
  const now = new Date().toISOString();
  const map = new Map();
  for (const item of items) {
    const code = String(item.caixa || '').trim().toUpperCase();
    if (!item.id || !code || !Number.isFinite(Date.parse(item.updatedAt))) throw new Error('Caixa inválida para persistência.');
    map.set(code, {code, at: new Date(item.updatedAt).toISOString(), item});
  }
  for (const item of deleted) {
    const code = String(item.caixa || '').trim().toUpperCase();
    if (!code) throw new Error('Código inválido para exclusão persistente.');
    map.set(code, {code, at: now, item: null});
  }
  const changes = [...map.values()];
  for (let i=0; i<changes.length; i+=100) {
    const batch = changes.slice(i,i+100);
    const result = await client.eval(APPLY_CAIXAS_CHANGES, 1, CAIXAS_CHANGES_KEY, JSON.stringify(batch));
    if (Number(result) !== batch.length) throw new Error('Upstash não confirmou todas as alterações de caixas.');
  }
}
