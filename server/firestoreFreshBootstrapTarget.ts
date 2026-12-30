/** Fail closed unless fresh bootstrap targets the isolated emulator or the
 * explicitly authorized cd-produtividade cloud project. Legacy Redis-only
 * operations are fenced separately until their Firestore writes are migrated. */
export function assertFreshBootstrapTarget(env:NodeJS.ProcessEnv=process.env):void {
  const emulator=env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:18082'&&
    env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:19099'&&
    env.FIRESTORE_BACKEND_PROJECT_ID==='demo-cd-validation'&&
    env.FIRESTORE_BACKEND_DATABASE_ID==='(default)'&&
    env.FIRESTORE_BACKEND_ALLOW_CLOUD!=='true';
  const cloud=!env.FIRESTORE_EMULATOR_HOST&&!env.FIREBASE_AUTH_EMULATOR_HOST&&
    env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'&&
    env.FIRESTORE_BACKEND_ALLOW_CLOUD==='true'&&
    env.FIRESTORE_BACKEND_PROJECT_ID==='cd-produtividade'&&
    env.FIRESTORE_BACKEND_DATABASE_ID==='(default)'&&
    env.FIRESTORE_BACKEND_UID==='biAUHIZLedMSTQNuV2YLAKdJbBe2'&&
    !!env.FIRESTORE_BACKEND_API_KEY?.trim();
  if(!emulator&&!cloud)throw Object.assign(Error('FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED'),{code:'FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED'});
}
