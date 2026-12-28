/** Explicit authority, never inferred from a cache or a non-empty staging collection. */
export const firebasePrimaryTarget=(env:NodeJS.ProcessEnv=process.env)=>env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'&&env.REDIS_PRIMARY_TEMPORARY!=='true';
export function redisRequiredForStartup(env:NodeJS.ProcessEnv=process.env){
 // Firestore-only never falls back to Redis, even if the legacy target is absent.
 if(env.FIRESTORE_ONLY==='true')return false;
 return env.REDIS_PRIMARY_TEMPORARY==='true'||env.FIRESTORE_BACKEND_TARGET!=='cd-produtividade';
}
export function migrationFlag(value:unknown,enabled:readonly string[]|string=['true','1','yes','on']){
 if(typeof value!=='string')return false;
 const allowed=typeof enabled==='string'?[enabled]:enabled;
 return allowed.includes(value.trim().toLowerCase());
}
export function migrationPauseState(env:NodeJS.ProcessEnv=process.env){
 const maintenance=migrationFlag(env.CD_MIGRATION_MAINTENANCE,['true','1','yes','on']);
 const paused=migrationFlag(env.CD_MIGRATION_PAUSED,['yes','true','1','on']);
 const maintenancePresent=typeof env.CD_MIGRATION_MAINTENANCE==='string';
 const pausedPresent=typeof env.CD_MIGRATION_PAUSED==='string';
 const maintenanceValid=maintenancePresent&&maintenance;
 const pausedValid=pausedPresent&&paused;
 return {maintenance,paused,effective:maintenance||paused,maintenancePresent,pausedPresent,maintenanceValid,pausedValid};
}
export type MigrationCertificate={
 version:1;status:'active';id:string;project:'cd-produtividade';database:'(default)';
 source:{baseRevision:string;baseCount:number;overlayRevision:string;overlayCount:number;overlayReceipts:number;journalRevision:string;frozenAt:string};
 compactDigest:string;caixasRevision:string;launchSnapshot:string;launchCount:number;boxCount:number;
 boxesScope?:'full'|'reduced-authorized'|'empty-authorized';
 canonicalVerified:true;pendingDigest:string;planId:string;
 budget:{day:string;reads:number;writes:number;basis:'reserved_upper_bound'};
};
let certificate:MigrationCertificate|undefined;
const hex=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function validateMigrationCertificate(value:any):MigrationCertificate{
 if(!value||value.version!==1||value.status!=='active'||value.project!=='cd-produtividade'||value.database!=='(default)'||!hex(value.id)||!hex(value.compactDigest)||!hex(value.launchSnapshot)||!hex(value.pendingDigest)||!hex(value.planId)||value.canonicalVerified!==true||
  !Number.isSafeInteger(value.launchCount)||value.launchCount<0||!Number.isSafeInteger(value.boxCount)||value.boxCount<0||
  (value.boxesScope!==undefined&&!['full','reduced-authorized','empty-authorized'].includes(value.boxesScope))||
  (value.boxCount===0&&value.boxesScope!=='empty-authorized')||(value.boxCount>0&&value.boxesScope==='empty-authorized')||
  !/^1:[a-f0-9]{64}$/.test(value.caixasRevision)||!value.source?.baseRevision||!value.source.overlayRevision||!value.source.journalRevision||!Number.isFinite(Date.parse(value.source.frozenAt))||
  ![value.source.baseCount,value.source.overlayCount,value.source.overlayReceipts,value.budget?.reads,value.budget?.writes].every(n=>Number.isSafeInteger(n)&&n>=0)||!/^\d{4}-\d{2}-\d{2}$/.test(value.budget?.day)||value.budget.basis!=='reserved_upper_bound'){
  throw Object.assign(Error('Comprovante da transferência de autoridade ausente ou inválido.'),{code:'MIGRATION_CERTIFICATE_INVALID',statusCode:503});
 }
 return value;
}
export function acceptMigrationCertificate(value:unknown){certificate=validateMigrationCertificate(value);return certificate;}
export function currentMigrationCertificate(){if(!certificate)throw Object.assign(Error('Transferência de autoridade ainda não validada.'),{code:'MIGRATION_NOT_VERIFIED',statusCode:503});return certificate;}

/** Startup after an explicitly frozen, approved handoff. Source revision checks
 * remain a pre-cutover responsibility; this does not contact or mutate Redis. */
export async function restoreMigrationAuthority(read:()=>Promise<unknown>,env:NodeJS.ProcessEnv,inherit:(budget:MigrationCertificate['budget'])=>void){
 if(!firebasePrimaryTarget(env)||env.FIRESTORE_HANDOFF_FROZEN!=='yes'||!/^[a-f0-9]{64}$/.test(env.FIRESTORE_HANDOFF_PLAN_ID||''))throw Error('migration_handoff_not_confirmed');
 const proof=validateMigrationCertificate(await read());
 if(proof.planId!==env.FIRESTORE_HANDOFF_PLAN_ID)throw Error('migration_handoff_plan_mismatch');
 inherit(proof.budget);
 return acceptMigrationCertificate(proof);
}
