import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {assertFirestoreOnlyStartupSafe} from '../server/firestoreStartupPolicy.ts';
const cloud:NodeJS.ProcessEnv={FIRESTORE_ONLY:'true',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_BACKEND_DATABASE_ID:'(default)',FIRESTORE_BACKEND_UID:'PLBc4nourMW6OsxipJWzVPop3Qg2',FIRESTORE_BACKEND_API_KEY:'placeholder'};
test('authorized Firestore-only startup does not require Redis',()=>{
 const result=assertFirestoreOnlyStartupSafe(cloud);
 assert.equal(result.firestoreOnly,true);
 assert.equal(result.requiresRedis,false);
});
test('Firestore-only startup refuses a wrong cloud project',()=>{
 assert.throws(()=>assertFirestoreOnlyStartupSafe({...cloud,FIRESTORE_BACKEND_PROJECT_ID:'other'}),/FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED/);
});
test('Firestore-only startup refuses Redis primary conflict',()=>{
 assert.throws(()=>assertFirestoreOnlyStartupSafe({...cloud,REDIS_PRIMARY_TEMPORARY:'true'}),/FIRESTORE_ONLY_REDIS_PRIMARY_CONFLICT/);
});

test('server recovery and writer lease follow the selected Firestore authority',async()=>{
 const {readFileSync}=await import('node:fs');
 const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
 assert.match(server,/if\(firestorePrimary\)return isFirestoreIdentityReady\(\) && hasFirestoreWriterLease\(\) && db\.hasRecoveredOperationalData\(\)/);
 assert.match(server,/if\(firestorePrimary\)await runStartupStage\('firebase_writer'/);
});
