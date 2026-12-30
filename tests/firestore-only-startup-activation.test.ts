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

test('Firestore-only never invokes the Redis automatic picking reconciler',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const start=source.indexOf('public async reconciliarPickingAutomatico()');
 assert.ok(start>=0,'automatic picking entry point must exist');
 const body=source.slice(start,source.indexOf('public async importarLoteContingencia(',start));
 assert.match(body,/if\(firestoreOnlyRequested\(\)\)return \[\];/);
 assert.ok(body.indexOf('if(firestoreOnlyRequested())return [];')<body.indexOf('resolvePickingBaseMissing('),
  'Firestore-only guard must precede remote lookups');
 assert.ok(body.indexOf('if(firestoreOnlyRequested())return [];')<body.indexOf('runLancamentosWrite('),
  'Firestore-only guard must precede legacy journal writes');
});

test('Redis-only administrative imports fail before external reads in Firestore-only',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 for(const [method,sideEffect] of [
  ['public async importarPickingAdministrativo(', 'await this.ensureCaixasAtualizadas()'],
  ['public async importarLoteContingencia(', 'const input = JSON.parse(raw)']
 ] as const){
  const start=source.indexOf(method);
  assert.ok(start>=0,method);
  const body=source.slice(start,source.indexOf(sideEffect,start)+sideEffect.length);
  assert.match(body,/if\(firestoreOnlyRequested\(\)\)throw/);
  assert.ok(body.indexOf('if(firestoreOnlyRequested())throw')<body.indexOf(sideEffect),method);
 }
});

test('Firestore-only confirmations commit before acknowledging and never invoke Redis cache writers',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const start=source.indexOf('private async confirmLancamentos<T>(');
 const legacy=source.indexOf('    const porOperador = [...new Map(rows.map(row => [row.separador_id, row])).values()];',start);
 assert.ok(start>=0&&legacy>start);
 const branch=source.slice(start,legacy);
 assert.match(branch,/if\(firestoreOnlyRequested\(\)\)/);
 assert.match(branch,/await repository\.confirmBatch\(/);
 assert.match(branch,/return \{\.\.\.\(committed\.response as object\),replayed:false\};/);
 assert.doesNotMatch(branch,/await this\.publishConfirmedLancamentos\(/);
 assert.doesNotMatch(branch,/saveLancamentosToUpstash\(/);
 assert.doesNotMatch(branch,/commitContingencia\(/);
});

test('Firestore-only launch deletion refuses unsupported DELETE outbox before mutation',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
 const start=source.indexOf('public bulkDeleteLancamentos(ids: string[])');
 const legacy=source.indexOf('    return this.runLancamentosWrite(',start);
 assert.ok(start>=0&&legacy>start);
 const branch=source.slice(start,legacy);
 const guard=branch.indexOf("FIRESTORE_ONLY_DELETE_OUTBOX_NOT_MIGRATED");
 const commit=branch.indexOf('await repository.replaceBatch(');
 assert.ok(guard>=0&&commit>guard,'unsupported DELETE must be rejected before Firestore mutation');
 assert.doesNotMatch(branch,/sharePointOutbox\\.stage\\(/);
});
