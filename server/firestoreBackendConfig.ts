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
