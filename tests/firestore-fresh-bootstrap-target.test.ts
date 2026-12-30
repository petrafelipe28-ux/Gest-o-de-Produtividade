import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {assertFreshBootstrapTarget} from '../server/firestoreFreshBootstrapTarget.ts';

const emulator={
 FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082',
 FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:19099',
 FIRESTORE_BACKEND_PROJECT_ID:'demo-cd-validation',
 FIRESTORE_BACKEND_DATABASE_ID:'(default)'
};
const cloud={
 FIRESTORE_BACKEND_TARGET:'cd-produtividade',
 FIRESTORE_BACKEND_ALLOW_CLOUD:'true',
 FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',
 FIRESTORE_BACKEND_DATABASE_ID:'(default)',
 FIRESTORE_BACKEND_UID:'PLBc4nourMW6OsxipJWzVPop3Qg2',
 FIRESTORE_BACKEND_API_KEY:'test-placeholder-not-a-real-key'
};
test('isolated emulator accepted',()=>assert.doesNotThrow(()=>assertFreshBootstrapTarget(emulator)));
test('explicit cloud target accepted',()=>assert.doesNotThrow(()=>assertFreshBootstrapTarget(cloud)));
test('cloud requires exact identity and explicit authorization',()=>{
 for(const key of Object.keys(cloud)){
  const invalid={...cloud};delete invalid[key];
  assert.throws(()=>assertFreshBootstrapTarget(invalid),/FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED/,key);
 }
});
test('cloud cannot run with emulator environment',()=>{
 assert.throws(()=>assertFreshBootstrapTarget({...cloud,FIRESTORE_EMULATOR_HOST:'localhost:8080'}));
});
test('emulator cannot be redirected to cloud',()=>{
 assert.throws(()=>assertFreshBootstrapTarget({...emulator,FIRESTORE_BACKEND_ALLOW_CLOUD:'true'}));
});
