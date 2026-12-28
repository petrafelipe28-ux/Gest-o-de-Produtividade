import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const backendUid = 'PLBc4nourMW6OsxipJWzVPop3Qg2';
const environment = process.env.FIRESTORE_EMULATOR_HOST
  ? await initializeTestEnvironment({
      projectId: 'demo-cd-validation',
      firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
    })
  : null;
const emulatorTest = environment ? test : test.skip;

after(async () => {
  if (!environment) return;
  await environment.clearFirestore();
  await environment.cleanup();
});

emulatorTest('public and unrelated authenticated users cannot read or write operational data', async () => {
  const id = randomUUID();
  const publicDb = environment.unauthenticatedContext().firestore();
  const unrelatedDb = environment.authenticatedContext('unrelated-user').firestore();
  const valid = { name: 'Synthetic Manager', email: 'manager@example.invalid' };

  await assertFails(getDocs(collection(publicDb, 'caixas_base')));
  await assertFails(setDoc(doc(publicDb, 'supervisores', id), valid));
  await assertFails(getDoc(doc(unrelatedDb, 'caixas_base', id)));
  await assertFails(setDoc(doc(unrelatedDb, 'config', id), { probe: true }));
  await assertFails(setDoc(doc(unrelatedDb, '_migration_checks', id), { kind: 'probe' }));
});

emulatorTest('the server identity can perform validated CRUD and bounded internal writes', async () => {
  const id = randomUUID();
  const db = environment.authenticatedContext(backendUid).firestore();
  const supervisor = doc(db, 'supervisores', id);

  await assertSucceeds(setDoc(supervisor, {
    name: 'Synthetic Manager',
    email: 'manager@example.invalid',
  }));
  assert.equal((await assertSucceeds(getDoc(supervisor))).data().name, 'Synthetic Manager');
  await assertSucceeds(updateDoc(supervisor, { name: 'Updated Synthetic Manager' }));
  await assertSucceeds(deleteDoc(supervisor));

  const meta = doc(db, 'config', `probe-${id}`);
  await assertSucceeds(setDoc(meta, { kind: 'synthetic', count: 1 }));
  const canary = doc(db, '_migration_checks', id);
  await assertSucceeds(setDoc(canary, { kind: 'synthetic-migration-test', nonce: id }));
  assert.equal((await assertSucceeds(getDoc(canary))).data().nonce, id);
  await assertSucceeds(deleteDoc(canary));
});

emulatorTest('session, rate limit and SharePoint outbox collections stay backend-only', async () => {
  const id = randomUUID();
  const backendDb = environment.authenticatedContext(backendUid).firestore();
  const publicDb = environment.authenticatedContext('ordinary-user').firestore();

  for(const collection of ['_sessions','_login_rate_limits']){
    await assertSucceeds(getDoc(doc(backendDb,collection,id)));
    await assertFails(getDoc(doc(publicDb,collection,id)));
    await assertFails(setDoc(doc(backendDb,collection,id),{invalid:true}));
  }

  await assertSucceeds(setDoc(doc(backendDb, '_sessions', id), {
    userId: 'synthetic-user',
    credentialVersion: 'synthetic-version',
    issuedAt: Date.now(),
    lastActivity: Date.now(),
    expiresAt: Date.now() + 600000,
  }));
  await assertSucceeds(setDoc(doc(backendDb, '_login_rate_limits', id), {
    count: 1,
    expiresAt: Date.now() + 60000,
  }));
  await assertSucceeds(setDoc(doc(backendDb, '_sharepoint_outbox', id), {
    pedido: id,
    chave_evento: 'synthetic-fingerprint',
    event: { tipo_evento: 'LANCAMENTO_EXPEDICAO' },
  }));
  await assertSucceeds(setDoc(doc(backendDb, '_sharepoint_ack', id), {
    pedido: id,
    chave_evento: 'synthetic-fingerprint',
  }));
  await assertSucceeds(setDoc(doc(backendDb, '_sharepoint_cursor', 'main'), {
    documentId: id,
  }));
  await assertFails(getDoc(doc(publicDb, '_sessions', id)));
  await assertSucceeds(getDoc(doc(backendDb,'_sessions',id)));
  await assertSucceeds(getDoc(doc(backendDb,'_login_rate_limits',id)));
  await assertFails(setDoc(doc(publicDb, '_sharepoint_outbox', id), { pedido: id }));
});

emulatorTest('domain validators apply to updates and indexed server queries remain allowed', async () => {
  const id = randomUUID();
  const db = environment.authenticatedContext(backendUid).firestore();
  const operator = doc(db, 'tempos_operacao', id);
  await assertSucceeds(setDoc(operator, {
    operadorId: 'synthetic-operator',
    loteId: 'synthetic-batch',
    timestampConfirmacao: new Date().toISOString(),
    tempoOciosoMs: 0,
    pausaDetectada: false,
  }));
  await assertFails(updateDoc(operator, { tempoOciosoMs: 'invalid' }));
  const result = await assertSucceeds(getDocs(query(
    collection(db, 'tempos_operacao'),
    where('operadorId', '==', 'synthetic-operator'),
  )));
  assert.equal(result.size, 1);
  await assertSucceeds(deleteDoc(operator));
});

emulatorTest('worker, recovery, quarantine and backup records stay backend-only', async () => {
  const id = randomUUID();
  const db = environment.authenticatedContext(backendUid).firestore();
  const publicDb = environment.authenticatedContext('ordinary-user').firestore();
  await assertSucceeds(setDoc(doc(db, '_worker_tasks', id), {
    id,
    kind: 'synthetic',
    payload: { probe: true },
    status: 'pending',
    attempts: 0,
  }));
  await assertSucceeds(setDoc(doc(db, '_recovery_scans', id), {
    status: 'pending-verification',
    operatorId: 'synthetic',
  }));
  await assertSucceeds(setDoc(doc(db, '_migration_quarantine', id), {
    kind: 'synthetic',
    source: 'emulator',
    reason: 'probe',
    status: 'quarantined',
  }));
  await assertSucceeds(setDoc(doc(db, '_firestore_backups', id), {
    version: 1,
    format: 'cd-firestore-backup-v1',
  }));
  await assertFails(getDoc(doc(publicDb, '_worker_tasks', id)));
  await assertFails(setDoc(doc(publicDb, '_migration_quarantine', id), { kind: 'probe' }));
});
