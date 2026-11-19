export interface ScanDraftItem {
  tempId: string;
  caixa: string;
  pedido: string;
  itens: number;
  cep_entrega?: string;
  rota?: string;
  origem: "base" | "manual";
  jaLancada: boolean;
}
export interface ScanDraft {
  version: 1;
  owner: string;
  savedAt: string;
  separadorId: string;
  observacoes: string;
  items: ScanDraftItem[];
  pending: Array<{ code: string; id: string; error?: string }>;
  retry: null | {
    confirmationId?: string;
    ids: string[];
    sepId: string;
    payload: Array<{
      separador_id: string;
      caixa: string;
      pedido?: string;
      itens?: number;
      observacoes?: string;
    }>;
  };
}
const text = (x: unknown, max = 500) =>
  typeof x === "string" && x.length <= max;
export const scanDraftKey = (owner: string) =>
  "cd_scan_draft_v1:" + encodeURIComponent(owner);
export function validateScanDraft(value: unknown, owner: string): ScanDraft {
  const d = value as ScanDraft;
  if (
    !d ||
    d.version !== 1 ||
    !owner ||
    d.owner !== owner ||
    !text(d.savedAt, 40) ||
    !Number.isFinite(Date.parse(d.savedAt)) ||
    !text(d.separadorId) ||
    !text(d.observacoes, 2000) ||
    !Array.isArray(d.items) ||
    d.items.length > 5000 ||
    !Array.isArray(d.pending) ||
    d.pending.length > 5000
  )
    throw new Error(
      "A fila salva é inválida. Preserve os dados e solicite suporte.",
    );
  const ids = new Set<string>();
  for (const item of d.items) {
    if (
      !item ||
      !text(item.tempId, 700) ||
      !item.tempId ||
      ids.has(item.tempId) ||
      !text(item.caixa) ||
      !text(item.pedido) ||
      !Number.isFinite(item.itens) ||
      item.itens < 0 ||
      !["base", "manual"].includes(item.origem) ||
      typeof item.jaLancada !== "boolean" ||
      (item.rota !== undefined && !text(item.rota)) ||
      (item.cep_entrega !== undefined && !text(item.cep_entrega))
    )
      throw new Error("Há itens inválidos na fila salva.");
    ids.add(item.tempId);
  }
  const codes = new Set<string>();
  for (const p of d.pending) {
    if (
      !p ||
      !text(p.code) ||
      !p.code ||
      codes.has(p.code) ||
      !text(p.id, 100) ||
      !p.id ||
      (p.error !== undefined && !text(p.error, 2000))
    )
      throw new Error("Há consultas inválidas na fila salva.");
    codes.add(p.code);
  }
  if (d.retry !== null) {
    const r = d.retry;
    if (
      !r ||
      (r.confirmationId !== undefined &&
        (typeof r.confirmationId !== "string" ||
          !/^[a-zA-Z0-9_-]{16,100}$/.test(r.confirmationId))) ||
      !text(r.sepId) ||
      !Array.isArray(r.ids) ||
      !r.ids.length ||
      new Set(r.ids).size !== r.ids.length ||
      r.ids.some((id) => !ids.has(id)) ||
      !Array.isArray(r.payload) ||
      r.payload.length !== r.ids.length
    )
      throw new Error("Confirmação pendente inválida. Não descarte a fila.");
    for (const row of r.payload)
      if (
        !row ||
        !text(row.caixa) ||
        row.separador_id !== r.sepId ||
        (row.pedido !== undefined && !text(row.pedido)) ||
        (row.itens !== undefined &&
          (!Number.isFinite(row.itens) || row.itens < 0)) ||
        (row.observacoes !== undefined && !text(row.observacoes, 2000))
      )
        throw new Error("Conteúdo da confirmação pendente inválido.");
  }
  return d;
}
export function readScanDraft(
  storage: Pick<Storage, "getItem">,
  owner: string,
): ScanDraft | null {
  const raw = storage.getItem(scanDraftKey(owner));
  return raw === null ? null : validateScanDraft(JSON.parse(raw), owner);
}
export function writeScanDraft(
  storage: Pick<Storage, "setItem" | "removeItem">,
  draft: ScanDraft,
) {
  validateScanDraft(draft, draft.owner);
  if (!draft.items.length && !draft.pending.length && !draft.retry) {
    storage.removeItem(scanDraftKey(draft.owner));
    return;
  }
  storage.setItem(scanDraftKey(draft.owner), JSON.stringify(draft));
}
