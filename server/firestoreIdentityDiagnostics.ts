import { MissingFirestoreBackendApiKey } from './firestoreBackendConfig.ts';

export type IdentityStep =
  | 'firestore_client' | 'auth_sdk_load' | 'auth_instance' | 'auth_emulator'
  | 'auth_persistence' | 'auth_sign_in' | 'auth_uid' | 'auth_token' | 'firestore_revision_read';

export type IdentityLog = (event: { stage: 'firebase_identity'; step: IdentityStep; result: 'start' | 'ok' | 'failed'; reason?: string; elapsedMs: number }) => void;

const firestoreCodes = new Set([
  'cancelled', 'unknown', 'invalid-argument', 'deadline-exceeded', 'not-found', 'already-exists',
  'permission-denied', 'resource-exhausted', 'failed-precondition', 'aborted', 'out-of-range',
  'unimplemented', 'internal', 'unavailable', 'data-loss', 'unauthenticated',
]);
const knownNodeCodes = new Set(['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_REQUIRE_ESM']);
// Stable internal budget codes are safe to expose; never log provider error messages or credentials.
const budgetCodes = new Set(['FIRESTORE_USAGE_UNKNOWN', 'FIRESTORE_LEDGER_UNAVAILABLE', 'FIRESTORE_BUDGET', 'FIRESTORE_CIRCUIT_OPEN', 'FIRESTORE_DAY_CHANGED', 'FIRESTORE_UNBOUNDED', 'FIRESTORE_SUSPENDED']);

export function safeFirebaseReason(error: unknown): string {
  if (error instanceof MissingFirestoreBackendApiKey) return 'firebase_backend_api_key_missing';
  if (typeof error !== 'object' || error === null) return 'dependency_error';
  const { code, message } = error as { code?: unknown; message?: unknown };
  // Google can return a prose error where Identity Toolkit normally returns an enum.
  // Match fixed markers only; neither the original code nor message is logged verbatim in that case.
  for (const hint of [code, message]) {
    if (typeof hint !== 'string') continue;
    if (/API_KEY_HTTP_REFERRER_BLOCKED|requests[- ]from[- ](?:referer|referrer)/i.test(hint)) return 'api_key_referrer_blocked';
    if (/API_KEY_IP_ADDRESS_BLOCKED|requests[- ]from[- ]ip[- ]address/i.test(hint)) return 'api_key_ip_blocked';
    if (/API_KEY_SERVICE_BLOCKED|requests[- ]to[- ]this[- ]api.*(?:are[- ])?blocked/i.test(hint)) return 'api_key_service_blocked';
    if (/API_KEY_INVALID|api[- ]key[- ]not[- ]valid/i.test(hint)) return 'api_key_invalid';
    if (/SERVICE_DISABLED|has[- ]not[- ]been[- ]used[- ]in[- ]project|it[- ]is[- ]disabled/i.test(hint)) return 'google_api_disabled';
  }
  if (typeof code === 'string' && (/^auth\/[a-z][a-z0-9]*(?:-[a-z0-9]+){0,9}$/.test(code) && code.length <= 68
      || firestoreCodes.has(code) || knownNodeCodes.has(code) || budgetCodes.has(code))) return code;
  if (message === 'Component auth has not been registered yet') return 'firebase_auth_component_unregistered';
  if (message === 'UID Firebase divergente.') return 'firebase_uid_mismatch';
  if (message === 'Token Firebase inválido.' || message === 'Identidade Firebase indisponível.') return 'firebase_token_invalid';
  if (message === 'Firestore indisponível.') return 'firestore_unavailable';
  return 'dependency_error';
}

export class FirebaseIdentityStepError extends Error {
  readonly step: IdentityStep;
  readonly reason: string;
  constructor(step: IdentityStep, reason: string) {
    super('Etapa da identidade Firebase não concluída.');
    this.step = step;
    this.reason = reason;
  }
}

export async function runFirebaseIdentityStep<T>(step: IdentityStep, run: () => T | Promise<T>, log?: IdentityLog): Promise<T> {
  const start = Date.now();
  log?.({ stage: 'firebase_identity', step, result: 'start', elapsedMs: 0 });
  try {
    const result = await run();
    log?.({ stage: 'firebase_identity', step, result: 'ok', elapsedMs: Date.now() - start });
    return result;
  } catch (error) {
    const reason = safeFirebaseReason(error);
    log?.({ stage: 'firebase_identity', step, result: 'failed', reason, elapsedMs: Date.now() - start });
    throw new FirebaseIdentityStepError(step, reason);
  }
}
