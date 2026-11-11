/** Aliases preserve the scanner's existing matching rules and first-row precedence. */
export function caixaAliases(value: string): string[] {
  const raw = String(value || '').trim().toUpperCase();
  const clean = raw.replace(/[\x00-\x1F\x7F]/g, '').trim();
  if (!clean) return raw ? ['raw:' + raw] : [];
  const keys = ['raw:' + raw, 'clean:' + clean];
  if (clean === 'PED-000' || clean === 'PED-') return keys;
  const stripped = clean.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
  if (stripped) keys.push('prefix:' + stripped);
  const digits = stripped.replace(/\D/g, '');
  if (digits) keys.push('digits:' + digits.replace(/^0+/, ''));
  return keys;
}

export class CaixaLookupIndex<T extends { caixa?: string; pedido?: string }> {
  private source: readonly T[] | null = null;
  private index = new Map<string, { row: T; position: number }>();

  find(rows: readonly T[], code: string): T | undefined {
    if (rows !== this.source) {
      this.index.clear();
      rows.forEach((row, position) => {
        for (const key of [...caixaAliases(row.caixa || ''), ...caixaAliases(row.pedido || '')]) {
          if (!this.index.has(key)) this.index.set(key, { row, position });
        }
      });
      this.source = rows;
    }
    let found: { row: T; position: number } | undefined;
    for (const key of caixaAliases(code)) {
      const candidate = this.index.get(key);
      if (candidate && (!found || candidate.position < found.position)) found = candidate;
    }
    return found?.row;
  }
}
