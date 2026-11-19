import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readScanDraft,
  writeScanDraft,
  scanDraftKey,
  validateScanDraft,
} from "../src/utils/scanDraft.ts";
const fixture = () => ({
  version: 1,
  owner: "one",
  savedAt: "2026-11-18T12:00:00Z",
  separadorId: "s",
  observacoes: "Synthetic",
  items: [
    {
      tempId: "t",
      caixa: "C",
      pedido: "P",
      itens: 2,
      origem: "base",
      jaLancada: false,
    },
  ],
  pending: [{ code: "D", id: "lookup-id", error: "timeout" }],
  retry: {
    ids: ["t"],
    sepId: "s",
    payload: [{ separador_id: "s", caixa: "C", pedido: "P", itens: 2 }],
  },
});
const store = () => {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (key) => values.delete(key),
  };
};
test("closed-tab draft restores exact queue, failed lookups and unconfirmed retry payload; accounts are isolated", () => {
  const storage = store(),
    draft = fixture();
  writeScanDraft(storage, draft);
  assert.deepEqual(readScanDraft(storage, "one"), draft);
  assert.equal(readScanDraft(storage, "two"), null);
  assert.throws(() => validateScanDraft(draft, "two"));
});
test("corrupt and mismatched retry data is preserved instead of silently discarded", () => {
  const storage = store();
  storage.setItem(scanDraftKey("one"), "{corrupt");
  assert.throws(() => readScanDraft(storage, "one"));
  assert.equal(storage.values.size, 1);
  const draft = fixture();
  draft.retry.ids = ["unknown"];
  assert.throws(() => writeScanDraft(storage, draft));
  assert.equal(storage.getItem(scanDraftKey("one")), "{corrupt");
});
test("confirmation ID is stored together with its payload, and older drafts still load", () => {
  const storage = store();
  const draft = fixture();
  writeScanDraft(storage, draft);
  assert.equal(readScanDraft(storage, "one").retry.confirmationId, undefined);
  draft.retry.confirmationId = 'synthetic-attempt-0001';
  writeScanDraft(storage, draft);
  assert.deepEqual(readScanDraft(storage, "one").retry, draft.retry);
  assert.throws(() => validateScanDraft({ ...draft, retry: { ...draft.retry, confirmationId: 'short' } }, 'one'));
});
test("empty queue clears only its account; quota errors are propagated to block new scans", () => {
  const storage = store(),
    draft = fixture();
  writeScanDraft(storage, draft);
  writeScanDraft(storage, { ...draft, owner: "two" });
  writeScanDraft(storage, { ...draft, items: [], pending: [], retry: null });
  assert.equal(readScanDraft(storage, "one"), null);
  assert.ok(readScanDraft(storage, "two"));
  assert.throws(
    () =>
      writeScanDraft(
        {
          ...storage,
          setItem() {
            throw Error("QuotaExceededError");
          },
        },
        draft,
      ),
    /QuotaExceeded/,
  );
});
