// Keep an account-scoped attempt ID across reloads and closed tabs until success.
// Storage failures fall back to in-memory retry protection for the current tab.
const pending = new Map<string, { signature: string; id: string }>();
function confirmationStorage(owner?: string): Storage {
  return owner && typeof localStorage !== "undefined"
    ? localStorage
    : sessionStorage;
}
const confirmationKey = (kind: string, owner?: string) =>
  owner
    ? `cd_pending_confirmation_v2_${encodeURIComponent(owner)}_${kind}`
    : `cd_pending_confirmation_${kind}`;
export function pendingConfirmationId(
  kind: string,
  payload: unknown,
  owner?: string,
): string {
  const key = confirmationKey(kind, owner);
  const signature = JSON.stringify(payload);
  let previous = pending.get(key);
  try {
    previous =
      JSON.parse(confirmationStorage(owner).getItem(key) || "null") || previous;
  } catch {}
  if (previous?.signature === signature) return previous.id;
  const value = { signature, id: crypto.randomUUID() };
  pending.set(key, value);
  try {
    confirmationStorage(owner).setItem(key, JSON.stringify(value));
  } catch {}
  return value.id;
}

export function completeConfirmation(kind: string, id: string, owner?: string) {
  const key = confirmationKey(kind, owner);
  if (pending.get(key)?.id === id) pending.delete(key);
  try {
    if (
      JSON.parse(confirmationStorage(owner).getItem(key) || "null")?.id === id
    )
      confirmationStorage(owner).removeItem(key);
  } catch {}
}
