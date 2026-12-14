// Independent migration preflight. No production config, Redis, or document writes.
export const target=Object.freeze({
  "projectId": "cd-produtividade",
  "appId": "1:25738288721:web:bc2b916ec73b8f65ce6270",
  "authDomain": "cd-produtividade.firebaseapp.com",
  "storageBucket": "cd-produtividade.firebasestorage.app",
  "messagingSenderId": "25738288721",
  "firestoreDatabaseId": "(default)"
});
export function migrationCredentials(env=process.env){
 if(env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST)throw Error('Emulador não permitido na pré-validação de destino real.');
 if(env.FIRESTORE_MIGRATION_PROJECT_ID!==target.projectId||env.FIRESTORE_MIGRATION_DATABASE_ID!==target.firestoreDatabaseId)throw Error('Confirme explicitamente o projeto e banco de destino.');
 const apiKey=env.FIRESTORE_MIGRATION_API_KEY?.trim(),email=env.FIRESTORE_MIGRATION_EMAIL?.trim(),password=env.FIRESTORE_MIGRATION_PASSWORD,uid=env.FIRESTORE_MIGRATION_UID?.trim();
 if(!apiKey||!email||!password||!uid)throw Error('Credenciais técnicas de migração incompletas.');
 return {apiKey,email,password,uid};
}
export const migrationCollections=['caixas_base','lancamentos','supervisores','separadores','tempos_ociosos','tempos_operacao','reinicios_produtividade','zeragens_metricas','exclusoes_metricas_antigas','estados_atividade','config','produtos','caixas_base_changes','_cache_snapshots'];
