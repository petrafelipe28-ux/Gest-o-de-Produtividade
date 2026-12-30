export class MissingFirestoreBackendApiKey extends Error {
  constructor() {
    super('A chave de API exclusiva do backend não foi configurada.');
  }
}

export function firestoreBackendConfig<T extends object>(config: T, env: NodeJS.ProcessEnv): T {
  // Keep the committed synthetic key for the loopback emulator, even when a real
  // environment variable happens to be present in the parent process.
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) return config;
  if (env.NODE_ENV !== 'production' && env.FIRESTORE_BACKEND_ALLOW_CLOUD !== 'true') return config;
  const apiKey = env.FIRESTORE_BACKEND_API_KEY?.trim();
  if (!apiKey) throw new MissingFirestoreBackendApiKey();
  return { ...config, apiKey };
}


/** Explicit migration target; do not infer authority from environment credentials.
 * Keep old browser settings intact and never redirect emulator fixtures. */
export function selectFirestoreProject<T extends object>(config:T,env:NodeJS.ProcessEnv):T {
  const target=env.FIRESTORE_BACKEND_TARGET;
  if(!target||target==='legacy')return config;
  if(target!=='cd-produtividade')throw new Error('Destino Firebase não reconhecido.');
  if(env.CD_LOCAL_PRIMARY_EMULATOR==='yes'){
    const fixture=config as {projectId?:string;firestoreDatabaseId?:string};
    if(env.FIRESTORE_BACKEND_ALLOW_CLOUD==='true'||env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'||env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:19099'||env.FIRESTORE_BACKEND_PROJECT_ID!=='demo-cd-validation'||env.FIRESTORE_BACKEND_DATABASE_ID!=='(default)'||fixture.projectId!=='demo-cd-validation'||(fixture.firestoreDatabaseId&&fixture.firestoreDatabaseId!=='(default)'))throw new Error('Emuladores inconsistentes.');
    return config;
  }
  if(env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST)throw new Error('Migração de nuvem proibida no emulador.');
  if(env.FIRESTORE_BACKEND_ALLOW_CLOUD!=='true'||env.FIRESTORE_BACKEND_PROJECT_ID!=='cd-produtividade'||env.FIRESTORE_BACKEND_DATABASE_ID!=='(default)'||env.FIRESTORE_BACKEND_UID!=='biAUHIZLedMSTQNuV2YLAKdJbBe2')throw new Error('Identidade ou destino Firebase de migração divergente.');
  if(!env.FIRESTORE_BACKEND_API_KEY?.trim())throw new MissingFirestoreBackendApiKey();
  // New project configuration, not a mix of credentials from both projects.
  return {
    projectId:'cd-produtividade',firestoreDatabaseId:'(default)',
    appId:'1:25738288721:web:bc2b916ec73b8f65ce6270',
    authDomain:'cd-produtividade.firebaseapp.com',
    storageBucket:'cd-produtividade.firebasestorage.app',
    messagingSenderId:'25738288721',
    apiKey:env.FIRESTORE_BACKEND_API_KEY.trim()
  } as unknown as T;
}
