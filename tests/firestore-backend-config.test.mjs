import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firestoreBackendConfig, selectFirestoreProject, MissingFirestoreBackendApiKey } from '../server/firestoreBackendConfig.ts';
import { migrationFlag, migrationPauseState } from '../server/migrationAuthority.ts';
import { MIGRATION_ACL_USER, MIGRATION_KEY_PATTERNS, MIGRATION_READ_COMMANDS, buildMigrationAclArgs } from '../scripts/cd-migration-redis-acl.mjs';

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

const newEnv={FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_ALLOW_CLOUD:'true',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_BACKEND_DATABASE_ID:'(default)',FIRESTORE_BACKEND_UID:'PLBc4nourMW6OsxipJWzVPop3Qg2',FIRESTORE_BACKEND_API_KEY:'synthetic-key'};
test('new Firebase target is opt-in and separates old browser config',()=>{
 assert.equal(selectFirestoreProject(appConfig,{}),appConfig);
 const c=selectFirestoreProject(appConfig,newEnv);
 assert.equal(c.projectId,'cd-produtividade');assert.equal(c.firestoreDatabaseId,'(default)');assert.equal(c.apiKey,'synthetic-key');assert.equal(appConfig.projectId,'project-fixture');
});
test('reject wrong project, DB, identity, emulator, missing key and unknown target',()=>{
 for(const patch of [{FIRESTORE_BACKEND_PROJECT_ID:'wrong'},{FIRESTORE_BACKEND_DATABASE_ID:'wrong'},{FIRESTORE_BACKEND_UID:'wrong'},{FIRESTORE_EMULATOR_HOST:'localhost'},{FIRESTORE_BACKEND_API_KEY:''},{FIRESTORE_BACKEND_TARGET:'wrong'}])assert.throws(()=>selectFirestoreProject(appConfig,{...newEnv,...patch}));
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

test('migration ACL uses only explicit read commands and project key patterns',()=>{
 const password='synthetic-only-migration-password';
 const args=buildMigrationAclArgs(password);
 assert.equal(args[0],'SETUSER');
 assert.equal(args[1],MIGRATION_ACL_USER);
 assert(args.includes('reset'));
 assert(args.includes('resetkeys'));
 assert(args.includes('resetcommands'));
 assert(MIGRATION_KEY_PATTERNS.includes('~upstash:*'));
 assert(MIGRATION_READ_COMMANDS.every(command=>args.includes('+'+command)));
 assert.deepEqual(MIGRATION_READ_COMMANDS.sort(),['get','hgetall','hlen','hmget','hscan','ping','scan','select','type'].sort());
 for(const forbidden of ['set','del','hset','hdel','eval','flushdb','flushall','acl','config','client','shutdown','psync','sync','replicaof'])assert.equal(args.includes('+'+forbidden),false);
 assert.throws(()=>buildMigrationAclArgs('short'),/migration_acl_password_required/);
});
