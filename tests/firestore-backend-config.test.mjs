import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firestoreBackendConfig, selectFirestoreProject, MissingFirestoreBackendApiKey } from '../server/firestoreBackendConfig.ts';
import { migrationFlag, migrationPauseState, redisRequiredForStartup } from '../server/migrationAuthority.ts';
import { MIGRATION_ACL_USER, MIGRATION_KEY_PATTERNS, MIGRATION_READ_COMMANDS, MIGRATION_CAPTURE_STRINGS, MIGRATION_CAPTURE_HASHES, buildMigrationAclArgs, isAuthorizedMigrationKey, isExplicitCaptureKey, migrationScanProbeKey, isRedisNopermError, assertMigrationSetDenied, buildKnownCaptureKeys } from '../scripts/cd-migration-redis-acl.mjs';
import { sessionDocumentId } from '../server/firestoreSessionStore.ts';
import { validateOutboxEvent, outboxLeaseValid } from '../server/firestoreSharePointOutbox.ts';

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

const newEnv={FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_BACKEND_DATABASE_ID:'(default)',FIRESTORE_BACKEND_UID:'1BpEc97g8WRY2aFzvomjwX1BPso2',FIRESTORE_BACKEND_API_KEY:'synthetic-key'};
test('new Firebase target is opt-in and separates old browser config',()=>{
 assert.equal(selectFirestoreProject(appConfig,{}),appConfig);
 const c=selectFirestoreProject(appConfig,newEnv);
 assert.equal(c.projectId,'cd-produtividade');assert.equal(c.firestoreDatabaseId,'(default)');assert.equal(c.apiKey,'synthetic-key');assert.equal(appConfig.projectId,'project-fixture');
});
test('reject wrong project, DB, identity, emulator, missing key and unknown target',()=>{
 for(const patch of [{FIRESTORE_BACKEND_PROJECT_ID:'wrong'},{FIRESTORE_BACKEND_DATABASE_ID:'wrong'},{FIRESTORE_BACKEND_UID:'wrong'},{FIRESTORE_EMULATOR_HOST:'localhost'},{FIRESTORE_BACKEND_API_KEY:''},{FIRESTORE_BACKEND_TARGET:'wrong'}])assert.throws(()=>selectFirestoreProject(appConfig,{...newEnv,...patch}));
});
test('primary emulator mode only accepts an isolated synthetic project and loopback endpoints',()=>{
 const fixture={projectId:'demo-cd-validation',firestoreDatabaseId:'(default)',apiKey:'fake'};
 const env={FIRESTORE_BACKEND_TARGET:'cd-produtividade',CD_LOCAL_PRIMARY_EMULATOR:'yes',FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:19099',FIRESTORE_BACKEND_PROJECT_ID:'demo-cd-validation',FIRESTORE_BACKEND_DATABASE_ID:'(default)'};
 assert.equal(selectFirestoreProject(fixture,env),fixture);
 for(const p of [{FIRESTORE_BACKEND_ALLOW_CLOUD:'true'},{FIRESTORE_EMULATOR_HOST:'localhost:18082'},{FIREBASE_AUTH_EMULATOR_HOST:''},{FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade'},{FIRESTORE_BACKEND_DATABASE_ID:'other'}])assert.throws(()=>selectFirestoreProject(fixture,{...env,...p}));
 assert.throws(()=>selectFirestoreProject({...fixture,projectId:'cd-produtividade'},env));
});

test('Render maintenance and paused flags both activate migration pause',()=>{
 assert.deepEqual(migrationPauseState({}),{maintenance:false,paused:false,effective:false,maintenancePresent:false,pausedPresent:false,maintenanceValid:false,pausedValid:false});
 assert.deepEqual(migrationPauseState({CD_MIGRATION_MAINTENANCE:'true'}),{maintenance:true,paused:false,effective:true,maintenancePresent:true,pausedPresent:false,maintenanceValid:true,pausedValid:false});
 assert.deepEqual(migrationPauseState({CD_MIGRATION_PAUSED:'yes'}),{maintenance:false,paused:true,effective:true,maintenancePresent:false,pausedPresent:true,maintenanceValid:false,pausedValid:true});
 assert.equal(migrationFlag(' TRUE '),true);
 assert.equal(migrationFlag('yes',['yes','true','1','on']),true);
 assert.equal(migrationFlag('','true'),false);
 assert.equal(migrationFlag('enabled'),false);
 assert.deepEqual(migrationPauseState({CD_MIGRATION_MAINTENANCE:'invalid',CD_MIGRATION_PAUSED:'invalid'}),{maintenance:false,paused:false,effective:false,maintenancePresent:true,pausedPresent:true,maintenanceValid:false,pausedValid:false});
});

test('startup Redis requirement follows only Redis-primary or non-Firebase modes',()=>{
 assert.equal(redisRequiredForStartup({REDIS_PRIMARY_TEMPORARY:'true'}),true);
 assert.equal(redisRequiredForStartup({REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'legacy'}),true);
 assert.equal(redisRequiredForStartup({REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade'}),false);
});

test('migration ACL uses only explicit read commands and project key patterns',()=>{
 const password='synthetic-only-migration-password';
 const args=buildMigrationAclArgs(password);
 assert.equal(args[0],'SETUSER');
 assert.equal(args[1],MIGRATION_ACL_USER);
 assert(args.includes('reset'));
 assert(args.includes('resetkeys'));
 assert(args.includes('-@all'));
 assert(MIGRATION_KEY_PATTERNS.includes('~upstash:*'));
 assert(MIGRATION_READ_COMMANDS.every(command=>args.includes('+'+command)));
 assert.equal(args.includes('+scan'),false);
 assert.equal(args.includes('+hscan'),true);
 assert.deepEqual(MIGRATION_READ_COMMANDS.sort(),['get','hscan','hlen','hmget','ping','type'].sort());
 for(const forbidden of ['set','del','hset','hdel','eval','flushdb','flushall','acl','config','client','shutdown','psync','sync','replicaof'])assert.equal(args.includes('+'+forbidden),false);
 assert.throws(()=>buildMigrationAclArgs('short'),/migration_acl_password_required/);
});

test('explicit capture allowlist rejects unknown keys and includes only known strings, hashes and manifest partitions',()=>{
 assert(MIGRATION_CAPTURE_STRINGS.includes('upstash:supervisores'));
 assert(MIGRATION_CAPTURE_HASHES.includes('base:caixas:v2'));
 assert.equal(isAuthorizedMigrationKey('cd:_migration_acl_probe_synthetic'),true);
 assert.equal(isExplicitCaptureKey('cd:_migration_acl_probe_synthetic'),false);
 assert.equal(isAuthorizedMigrationKey('upstash:caixas_base'),true);
 assert.equal(isAuthorizedMigrationKey('_migration_acl_probe_synthetic'),false);
 assert.equal(isAuthorizedMigrationKey('private:secret'),false);
 assert.equal(isAuthorizedMigrationKey(''),false);
 const digest='a'.repeat(64);
 const manifest=JSON.stringify({version:1,parts:[{key:'upstash:lancamentos:month:2026-12:'+digest}]});
 const known=buildKnownCaptureKeys(manifest);
 assert.equal(known.includes('upstash:lancamentos:month:2026-12:'+digest),true);
 assert.equal(known.includes('private:secret'),false);
 const knownWithOperators=buildKnownCaptureKeys(manifest,['sep_1']);
 assert.equal(knownWithOperators.includes('operador:estado_atividade:sep_1'),true);
 assert.equal(knownWithOperators.includes('operador:last_bip:sep_1'),true);
 assert.throws(()=>buildKnownCaptureKeys(JSON.stringify({version:1,parts:[{key:'private:secret'}]})),/migration_partition_key_invalid/);
 const probe=migrationScanProbeKey('synthetic-uuid');
 assert.equal(probe,'cd:_migration_acl_probe_synthetic-uuid');
 assert.equal(isAuthorizedMigrationKey(probe),true);
 assert.equal(migrationScanProbeKey('bad:uuid'),'cd:_migration_acl_probe_invalid');
});

test('real NOPERM contract rejects SET inside cd namespace and fails if SET is allowed',async()=>{
 const probe=migrationScanProbeKey('synthetic-noperm-test');
 assert.equal(isAuthorizedMigrationKey(probe),true);
 const denied={set:async()=>{const error=new Error('NOPERM SET is not allowed');error.code='NOPERM';throw error;}};
 assert.deepEqual(await assertMigrationSetDenied(denied,probe),{status:'noperm',probeKey:probe});
 const allowed={set:async()=> 'OK'};
 await assert.rejects(()=>assertMigrationSetDenied(allowed,probe),/migration_acl_set_was_allowed/);
 const unrelated={set:async()=>{throw new Error('READONLY connection issue');}};
 await assert.rejects(()=>assertMigrationSetDenied(unrelated,probe),/migration_acl_noperm_test_error/);
 assert.equal(isRedisNopermError({code:'NOPERM'}),true);
 assert.equal(isRedisNopermError({message:'READONLY connection issue'}),false);
});

test('Firestore session keys are bounded and outbox events are idempotent-shaped',()=>{
 const id='a'.repeat(43);
 assert.equal(sessionDocumentId('cd:sessions:v1:'+id),id);
 assert.throws(()=>sessionDocumentId('cd:sessions:v1:short'),/invalid_session_key/);
 assert.throws(()=>sessionDocumentId('private:'+id),/invalid_session_key/);
 const event={pedido:'123456789',chave_evento:'fingerprint',event:{tipo_evento:'LANCAMENTO_EXPEDICAO'}};
 assert.deepEqual(validateOutboxEvent(event),event);
 assert.throws(()=>validateOutboxEvent({...event,pedido:''}),/invalid_outbox_event/);
 assert.throws(()=>validateOutboxEvent({...event,event:null}),/invalid_outbox_event/);
 assert.equal(outboxLeaseValid({leaseOwner:'worker-a',leaseExpiresAt:2000,chave_evento:'x'},'worker-a',1000),true);
 assert.equal(outboxLeaseValid({leaseOwner:'worker-b',leaseExpiresAt:2000,chave_evento:'x'},'worker-a',1000),false);
 assert.equal(outboxLeaseValid({leaseOwner:'worker-a',leaseExpiresAt:1000,chave_evento:'x'},'worker-a',1000),false);
});
