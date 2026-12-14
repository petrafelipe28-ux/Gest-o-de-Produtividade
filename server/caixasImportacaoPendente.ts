import type { CaixaBase } from '../src/types';

export const CAIXAS_IMPORTACAO_PENDENTE_KEY = 'caixas:importacao:pendentes:20261203';

/** Read-only operational overlay. Never publish this data as a Firestore revision. */
export function parseCaixasPendentes(raw: string | null): CaixaBase[] {
  if (raw === null) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 20000) {
    throw new Error('Lote de caixas pendentes inválido');
  }
  const byCode = new Map<string, CaixaBase>();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Registro pendente inválido');
    const { caixa, pedido, itens, data_captacao } = row;
    if (typeof caixa !== 'string' || !/^\d+$/.test(caixa.trim()) ||
        typeof pedido !== 'string' || !/^\d+$/.test(pedido.trim()) ||
        !Number.isSafeInteger(itens) || itens < 1 ||
        (data_captacao != null && (typeof data_captacao !== 'string' || !Number.isFinite(Date.parse(data_captacao))))) {
      throw new Error('Campos da caixa pendente inválidos');
    }
    const code = caixa.trim();
    const date = data_captacao == null ? undefined : new Date(data_captacao).toISOString();
    const item: CaixaBase = {
      id: 'cx_' + code, caixa: code, pedido: pedido.trim(), itens,
      ...(date ? {data_captacao: date} : {}), updatedAt: typeof row.updatedAt==='string' ? row.updatedAt : date || ''
    };
    const old = byCode.get(code);
    if (old && JSON.stringify(old) !== JSON.stringify(item)) throw new Error('Caixa pendente com dados conflitantes');
    byCode.set(code, item);
  }
  return [...byCode.values()];
}

export function combinarCaixasPendentes(official: CaixaBase[], pending: CaixaBase[]): CaixaBase[] {
  if (!pending.length) return official;
  const codes = new Set(official.map(c => c.caixa.trim().toUpperCase()));
  const ids = new Set(official.map(c => c.id));
  return [...official, ...pending.filter(c => !codes.has(c.caixa) && !ids.has(c.id))];
}
