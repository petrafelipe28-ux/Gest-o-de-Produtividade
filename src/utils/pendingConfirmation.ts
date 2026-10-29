// Keep an attempt ID until a successful response, including after a page reload.
// Storage failures fall back to in-memory retry protection for the current tab.
const pending = new Map<string, { signature: string; id: string }>();
export function pendingConfirmationId(kind: string, payload: unknown): string {
  const key = `cd_pending_confirmation_${kind}`;
  const signature = JSON.stringify(payload);
  let previous = pending.get(key);
  try { previous = JSON.parse(sessionStorage.getItem(key) || 'null') || previous; } catch {}
  if (previous?.signature === signature) return previous.id;
  const value = { signature, id: crypto.randomUUID() };
  pending.set(key, value);
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch {}
  return value.id;
}

export function completeConfirmation(kind: string, id: string) {
  const key = `cd_pending_confirmation_${kind}`;
  if (pending.get(key)?.id === id) pending.delete(key);
  try {
    if (JSON.parse(sessionStorage.getItem(key) || 'null')?.id === id) sessionStorage.removeItem(key);
  } catch {}
}
