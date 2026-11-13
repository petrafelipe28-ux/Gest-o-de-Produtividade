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
  onFailure?: () => void;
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
      let user = options.currentUser();
      if (user && user.uid !== options.uid) throw new Error('UID Firebase divergente.');
      const signedIn = !user;
      if (!user) user = await options.signIn();
      if (user.uid !== options.uid || options.currentUser()?.uid !== options.uid) throw new Error('UID Firebase divergente.');
      // The official SDK refreshes expiring tokens. Force a refresh near expiry
      // so recovery is exercised before the previous token stops working.
      const result = await user.getIdTokenResult(!signedIn && !startup && expires - now() <= 5 * 60_000);
      const expiration = Date.parse(result.expirationTime);
      if (!(expiration > now()) || options.currentUser()?.uid !== options.uid) throw new Error('Token Firebase inválido.');
      if (startup || signedIn || !ready()) await options.probe();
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
      } catch {
        options.onFailure?.();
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
