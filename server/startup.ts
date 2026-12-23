import { FirebaseIdentityStepError, safeFirebaseReason } from './firestoreIdentityDiagnostics';

const safeReasons = new Map([
  ['Identidade Firebase do servidor não configurada.', 'firebase_config_missing'],
  ['Projeto ou banco Firebase divergente.', 'firebase_config_mismatch'],
  ['UID Firebase divergente.', 'firebase_uid_mismatch'],
  ['Conexão de nuvem não habilitada.', 'firebase_cloud_disabled'],
  ['Firestore indisponível.', 'firestore_unavailable'],
  ['redis_unavailable', 'redis_unavailable'],
  ['redis_primary_pending_changes', 'redis_primary_pending_changes'],
  ['recovery_incomplete', 'recovery_incomplete'],
]);
type StartupStage = 'firebase_writer' | 'redis_primary_guard' | 'firebase_identity' | 'redis_ping' | 'database_recovery';

export function runStartupStage<T>(
  stage: StartupStage,
  timeoutMs: number,
  run: () => Promise<T>,
  log: (event: { stage: StartupStage; result: string; reason?: string; step?: string; elapsedMs: number; rssMiB: number }) => void,
): Promise<T> {
  const start = Date.now();
  const report = (result: string, reason?: string, step?: string) => log({
    stage, result, reason, step, elapsedMs: Date.now() - start,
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
      else if (error instanceof FirebaseIdentityStepError) report('failed', error.reason, error.step);
      else report('failed', safeReasons.get(error?.message) || safeFirebaseReason(error));
      throw error;
    },
  ).finally(() => clearTimeout(timer));
}

/** One recovery at a time. A failed or timed-out attempt must never unlock
 * operational routes or overlap another attempt. */
export class OperationalRecoveryGate {
 private opened=false;
 private running:Promise<boolean>|undefined;
 ready(){return this.opened;}
 invalidate(){this.opened=false;}
 attempt(recover:()=>Promise<boolean>):Promise<boolean>{
  if(this.opened)return Promise.resolve(true);
  if(this.running)return this.running;
  this.running=Promise.resolve().then(recover).then(ok=>{this.opened=ok===true;return this.opened;},()=>false).finally(()=>{this.running=undefined;});
  return this.running;
 }
}

/** In Redis-primary mode TCP readiness must not precede data readiness. A
 * single bounded retry handles a transient Redis error without overlapping
 * attempts. No HTTP listener is opened after a failed recovery. */
export async function requireOperationalStartup(recover:()=>Promise<boolean>, pause:()=>Promise<void> = ()=>new Promise(resolve=>setTimeout(resolve,5000))):Promise<void>{
  if(await recover())return;
  await pause();
  if(await recover())return;
  throw new Error('recovery_incomplete');
}

