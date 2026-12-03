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

type ConfirmedChange = { code: string; at: string; item: any };
const normalizeCode = (value: unknown) =>
  typeof value === 'string' ? value.trim().toUpperCase()
    : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : '';

export function inspectConfirmedCaixas(records: string[] | Record<string, string>) {
  const counts = { total: 0, upserts: 0, deletions: 0, normalized: 0,
    invalidJson: 0, invalidEnvelope: 0, invalidCode: 0, invalidAt: 0,
    missingItem: 0, invalidItem: 0, codeMismatch: 0, fieldMismatch: 0, conflictingCode: 0 };
  const changes = new Map<string, ConfirmedChange>();
  for (const [field, raw] of Object.entries(records)) {
    counts.total++;
    let change;
    try { change = JSON.parse(raw); } catch { counts.invalidJson++; continue; }
    if (!change || typeof change !== 'object' || Array.isArray(change)) { counts.invalidEnvelope++; continue; }
    const code = normalizeCode(change.code);
    if (!code) { counts.invalidCode++; continue; }
    if (!Array.isArray(records) && normalizeCode(field) !== code) { counts.fieldMismatch++; continue; }
    if (typeof change.at !== 'string' || !Number.isFinite(Date.parse(change.at))) { counts.invalidAt++; continue; }
    if (!Object.prototype.hasOwnProperty.call(change, 'item')) { counts.missingItem++; continue; }
    if (change.item !== null) {
      if (!change.item || typeof change.item !== 'object' || Array.isArray(change.item) ||
          typeof change.item.id !== 'string' || !change.item.id.trim()) { counts.invalidItem++; continue; }
      if (normalizeCode(change.item.caixa) !== code) { counts.codeMismatch++; continue; }
    }
    const previous = changes.get(code);
    if (previous) {
      if (Date.parse(previous.at) === Date.parse(change.at) && JSON.stringify(previous.item) !== JSON.stringify(change.item)) {
        counts.conflictingCode++;
        continue;
      }
      if (Date.parse(previous.at) > Date.parse(change.at)) {
        if (change.item === null) counts.deletions++; else counts.upserts++;
        continue;
      }
    }
    if (change.code !== code || (!Array.isArray(records) && field !== code)) counts.normalized++;
    if (change.item === null) counts.deletions++; else counts.upserts++;
    changes.set(code, { code, at: change.at, item: change.item });
  }
  return { counts, changes, invalid: counts.total - counts.upserts - counts.deletions };
}

export class InvalidConfirmedCaixas extends Error {
  readonly counts: ReturnType<typeof inspectConfirmedCaixas>['counts'];
  constructor(counts: ReturnType<typeof inspectConfirmedCaixas>['counts']) {
    super('Registro inválido nas alterações persistentes de caixas.');
    this.counts = counts;
  }
}

export function mergeConfirmedCaixas(base: any[], records: string[] | Record<string, string>): any[] {
  const { counts, changes, invalid } = inspectConfirmedCaixas(records);
  if (invalid) throw new InvalidConfirmedCaixas(counts);
  if (counts.normalized) console.info('[Upstash Redis] Alterações históricas de caixas normalizadas em memória:', counts.normalized);
  const byCode = new Map(base.filter(x => x?.caixa).map(x => [normalizeCode(x.caixa), x]));
  for (const { code, at, item } of changes.values()) {
    const current = byCode.get(code);
    if (current?.updatedAt && Date.parse(current.updatedAt) > Date.parse(at)) continue;
    if (item === null) byCode.delete(code);
    else byCode.set(code, item);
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
