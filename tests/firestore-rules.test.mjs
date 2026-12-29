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
