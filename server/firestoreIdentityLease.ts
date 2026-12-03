import { runFirebaseIdentityStep, type IdentityLog } from './firestoreIdentityDiagnostics';

export interface BackendFirebaseUser {
  uid: string;
  getIdTokenResult(forceRefresh?: boolean): Promise<{ expirationTime: string }>;
}

/** Checks Firebase Auth away from the request and Firestore hot paths. */
export function createFirestoreIdentityLease(options: {
  uid: string;
  signIn: () => Promise<BackendFirebaseUser>;
  currentUser: () => BackendFirebaseUser | null;
  probe: () => Promise<unknown>;
  now?: () => number;
  logStartup?: IdentityLog;
  onFailure?: (error: unknown) => void;
}) {
  const now = options.now || Date.now;
  let expires = 0;
  let inFlight: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = true;
  let retryMs = 30_000;
  const ready = () => options.currentUser()?.uid === options.uid && expires > now();

  function check(startup = false) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const log = startup ? options.logStartup : undefined;
      const current = options.currentUser();
      const user = current ?? await runFirebaseIdentityStep('auth_sign_in', options.signIn, log);
      await runFirebaseIdentityStep('auth_uid', () => {
        if (user.uid !== options.uid || options.currentUser()?.uid !== options.uid) throw new Error('UID Firebase divergente.');
      }, log);
      // Force a refresh near expiry; do not replace a still-valid lease on transient failure.
      const expiration = await runFirebaseIdentityStep('auth_token', async () => {
        const result = await user.getIdTokenResult(!!current && !startup && expires - now() <= 5 * 60_000);
        const value = Date.parse(result.expirationTime);
        if (!(value > now()) || options.currentUser()?.uid !== options.uid) throw new Error('Token Firebase inválido.');
        return value;
      }, log);
      if (startup || !current || !ready()) await runFirebaseIdentityStep('firestore_revision_read', options.probe, log);
      if (options.currentUser()?.uid !== options.uid || !(expiration > now())) throw new Error('Identidade Firebase indisponível.');
      expires = expiration;
    })().finally(() => { inFlight = undefined; });
    return inFlight;
  }

  function schedule(delay: number) {
    if (stopped) return;
    timer = setTimeout(async () => {
      try {
        await check();
        retryMs = 30_000;
        schedule(60_000);
      } catch (error) {
        options.onFailure?.(error);
        schedule(retryMs);
        retryMs = Math.min(retryMs * 2, 5 * 60_000);
      }
    }, delay);
    timer.unref?.();
  }

  return {
    ready, check,
    async start() { await check(true); stopped = false; schedule(60_000); },
    stop() { stopped = true; clearTimeout(timer); }
  };
}
