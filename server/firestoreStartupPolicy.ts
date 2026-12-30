import {firestoreOnlyRequested} from './firestoreOnlyConfig.ts';
import {assertFreshBootstrapTarget} from './firestoreFreshBootstrapTarget.ts';

/** Pure startup policy: no connections, credentials, or side effects. */
export function evaluateStartupPolicy(env:NodeJS.ProcessEnv=process.env){
 const firestoreOnly=firestoreOnlyRequested(env);
 const redisPrimary=env.REDIS_PRIMARY_TEMPORARY==='true';
 if(firestoreOnly&&redisPrimary)throw Object.assign(Error('FIRESTORE_ONLY_REDIS_PRIMARY_CONFLICT'),{code:'FIRESTORE_ONLY_REDIS_PRIMARY_CONFLICT'});
 const firebasePrimary=firestoreOnly||(!redisPrimary&&env.FIRESTORE_BACKEND_TARGET==='cd-produtividade');
 return {firestoreOnly,redisPrimary,firebasePrimary,requiresRedis:!firebasePrimary,allowsRedisRecoveryPortal:!firestoreOnly&&!redisPrimary};
}

/** Activate only an authorized Firestore-only target. Legacy Redis writers remain individually disabled. */
export function assertFirestoreOnlyStartupSafe(env:NodeJS.ProcessEnv=process.env){
 const policy=evaluateStartupPolicy(env);
 if(policy.firestoreOnly)assertFreshBootstrapTarget(env);
 return policy;
}
