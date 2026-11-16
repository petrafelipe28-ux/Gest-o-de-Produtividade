import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firestoreBackendConfig, MissingFirestoreBackendApiKey } from '../server/firestoreBackendConfig.ts';

const appConfig = Object.freeze({apiKey:'browser-fixture',projectId:'project-fixture',firestoreDatabaseId:'db-fixture'});

test('cloud backend overrides the key but preserves the browser object and database settings', () => {
  const config = firestoreBackendConfig(appConfig,{NODE_ENV:'production',FIRESTORE_BACKEND_API_KEY:' server-fixture '});
  assert.deepEqual(config,{...appConfig,apiKey:'server-fixture'});
  assert.equal(appConfig.apiKey,'browser-fixture');
});

test('cloud startup never falls back to the browser key', () => {
  for (const env of [{NODE_ENV:'production'},{FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_API_KEY:' '}]) {
    assert.throws(()=>firestoreBackendConfig(appConfig,env),MissingFirestoreBackendApiKey);
  }
});

test('loopback emulator keeps its fixture key', () => {
  assert.equal(firestoreBackendConfig(appConfig,{NODE_ENV:'production',FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082',FIRESTORE_BACKEND_API_KEY:'server-fixture'}),appConfig);
});
