import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {evaluateStartupPolicy,assertFirestoreOnlyStartupSafe} from '../server/firestoreStartupPolicy.ts';
import {redisRequiredForStartup} from '../server/migrationAuthority.ts';
import {assertFreshBootstrapTarget} from '../server/firestoreFreshBootstrapTarget.ts';

test('fresh Firestore-only selects Firestore without Redis or legacy recovery portal',()=>{
 const env={FIRESTORE_ONLY:'true'};
 assert.deepEqual(evaluateStartupPolicy(env),{firestoreOnly:true,redisPrimary:false,firebasePrimary:true,requiresRedis:false,allowsRedisRecoveryPortal:false});
 assert.equal(redisRequiredForStartup(env),false);
 assert.throws(()=>assertFirestoreOnlyStartupSafe(env),{code:'FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED'});
});
test('contradictory primary mode is rejected before startup side effects',()=>{
 const env={FIRESTORE_ONLY:'true',REDIS_PRIMARY_TEMPORARY:'true'};
 assert.throws(()=>evaluateStartupPolicy(env),{code:'FIRESTORE_ONLY_REDIS_PRIMARY_CONFLICT'});
 assert.throws(()=>assertFirestoreOnlyStartupSafe(env),{code:'FIRESTORE_ONLY_REDIS_PRIMARY_CONFLICT'});
});
test('invalid Firestore-only value fails closed',()=>{
 for(const value of ['TRUE','1','yes','tru'])assert.throws(()=>evaluateStartupPolicy({FIRESTORE_ONLY:value}),{code:'FIRESTORE_ONLY_CONFIGURATION_INVALID'});
});
test('legacy modes retain existing startup authority',()=>{
 assert.equal(evaluateStartupPolicy({}).requiresRedis,true);
 assert.equal(evaluateStartupPolicy({REDIS_PRIMARY_TEMPORARY:'true'}).redisPrimary,true);
 assert.equal(evaluateStartupPolicy({FIRESTORE_BACKEND_TARGET:'cd-produtividade'}).requiresRedis,false);
 assert.equal(evaluateStartupPolicy({FIRESTORE_BACKEND_TARGET:'cd-produtividade'}).allowsRedisRecoveryPortal,true);
});
test('real server uses policy and keeps startup blocker',async()=>{
 const source=await readFile('server.ts','utf8');
 assert.match(source,/const startupPolicy=evaluateStartupPolicy\(\)/);
 assert.match(source,/const firestorePrimary=startupPolicy\.firebasePrimary/);
 assert.match(source,/assertFirestoreOnlyStartupSafe\(\)/);
 assert.match(source,/startupPolicy\.allowsRedisRecoveryPortal/);
});

test('authorized production bootstrap UID matches the configured backend identity',()=>{
 const env={FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_BACKEND_DATABASE_ID:'(default)',FIRESTORE_BACKEND_UID:'1BpEc97g8WRY2aFzvomjwX1BPso2',FIRESTORE_BACKEND_API_KEY:'synthetic-key'};
 assert.doesNotThrow(()=>assertFreshBootstrapTarget(env));
 assert.throws(()=>assertFreshBootstrapTarget({...env,FIRESTORE_BACKEND_UID:'unapproved-user'}),{code:'FIRESTORE_ONLY_TARGET_NOT_AUTHORIZED'});
});
