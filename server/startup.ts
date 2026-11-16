const safeReasons = new Map([
  ['Identidade Firebase do servidor não configurada.', 'firebase_config_missing'],
  ['Projeto ou banco Firebase divergente.', 'firebase_config_mismatch'],
  ['UID Firebase divergente.', 'firebase_uid_mismatch'],
  ['Conexão de nuvem não habilitada.', 'firebase_cloud_disabled'],
  ['Firestore indisponível.', 'firestore_unavailable'],
  ['redis_unavailable', 'redis_unavailable'],
  ['recovery_incomplete', 'recovery_incomplete'],
]);
const safeCodes = new Set([
  'permission-denied', 'unavailable', 'deadline-exceeded',
  'auth/invalid-credential', 'auth/wrong-password', 'auth/user-disabled', 'auth/user-not-found',
  'auth/operation-not-allowed', 'auth/network-request-failed', 'auth/too-many-requests',
]);
type StartupStage = 'firebase_identity' | 'redis_ping' | 'database_recovery';

export function runStartupStage<T>(
  stage: StartupStage,
  timeoutMs: number,
  run: () => Promise<T>,
  log: (event: { stage: StartupStage; result: string; reason?: string; elapsedMs: number; rssMiB: number }) => void,
): Promise<T> {
  const start = Date.now();
  const report = (result: string, reason?: string) => log({
    stage, result, reason, elapsedMs: Date.now() - start,
    rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
  });
  report('start');
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('boot_deadline')), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(run), deadline]).then(
    result => { report('ok'); return result; },
    error => {
      if (error instanceof Error && error.message === 'boot_deadline') report('timeout', 'startup_deadline');
      else report('failed', safeReasons.get(error?.message) || (safeCodes.has(error?.code) ? error.code : 'dependency_error'));
      throw error;
    },
  ).finally(() => clearTimeout(timer));
}
