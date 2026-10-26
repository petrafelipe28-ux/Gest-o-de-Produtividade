import { createHash } from 'node:crypto';

function decode(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k,x]) => [k, decode(x)]));
  throw new Error('Tipo de campo não suportado no backup bruto.');
}
function normalize(record) {
  if (record.name && record.fields) return {
    ...Object.fromEntries(Object.entries(record.fields).map(([k,v]) => [k, decode(v)])),
    id: record.name.split('/').at(-1),
    _sourceUpdateTime: record.updateTime
  };
  return { ...record };
}
function time(record) {
  // Não inventa updatedAt com a hora em que a análise foi executada.
  for (const value of [record._sourceUpdateTime, record.updatedAt, record.criadoEm, record.createdAt]) {
    const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
export function auditRawBackup(input) {
  if (!input || Array.isArray(input)) throw new Error('Exigido envelope de backup bruto; array de snapshot não é prova da coleta original.');
  const raw = input.firestore_documents || input.documents || input.rawDocuments;
  if (!Array.isArray(raw)) throw new Error('Backup bruto ausente. Snapshot consolidado não substitui documentos originais.');
  const ids = new Set(), groups = new Map(), metadata = [];
  for (const rawRecord of raw) {
    const record = normalize(rawRecord);
    if (!record.id || ids.has(record.id)) throw new Error('ID ausente ou repetido no backup bruto.');
    ids.add(record.id);
    if (record.id === '_meta_info' && !record.caixa) { metadata.push(record); continue; }
    const code = String(record.caixa ?? '').trim().toUpperCase();
    if (!code) throw new Error('Documento sem código de caixa: ' + record.id);
    const group = groups.get(code) || [];
    group.push({ ...record, caixa: code });
    groups.set(code, group);
  }
  const items = [], discarded = [], conflicts = [];
  for (const [code, group] of [...groups].sort(([a],[b]) => a.localeCompare(b))) {
    group.sort((a,b) => (time(b) ?? -Infinity) - (time(a) ?? -Infinity) || a.id.localeCompare(b.id));
    const winner = group[0];
    const ambiguous = group.length > 1 && (group.some(r => time(r) === null) ||
      group.slice(1).some(r => time(r) === time(winner) &&
        JSON.stringify([r.pedido,r.itens]) !== JSON.stringify([winner.pedido,winner.itens])));
    if (ambiguous) conflicts.push({ caixa: code, sourceIds: group.map(r => r.id), reason: 'Sem data confiável ou empate com dados divergentes.' });
    items.push(winner);
    for (const record of group.slice(1)) discarded.push({ caixa: code, keptId: winner.id, discardedId: record.id, kept: winner, discarded: record });
  }
  const source = input._metadata || input.metadata || {};
  return {
    summary: {
      rawCount: raw.length, metadataCount: metadata.length, uniqueCount: items.length,
      duplicateCount: discarded.length, conflictCount: conflicts.length,
      idsUnique: ids.size === raw.length,
      sourceConsistencyClaimed: source.consistencyValidated === true,
      // Uma análise local não atesta o estado atual do Firestore.
      publicationReady: false,
      sourceReadTime: source.readTime || null,
      sha256: createHash('sha256').update(JSON.stringify(raw)).digest('hex')
    },
    items, discarded, conflicts, metadata
  };
}
