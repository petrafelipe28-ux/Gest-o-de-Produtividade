import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate} from 'firebase/firestore';
import {createIntervalExclusionsRepository,createFirestoreIntervalExclusionStore}
 from '../server/firestoreIntervalExclusions.ts';
test('Firestore emulator: persisted interval exclusion remains durable after repository recreation',async(t)=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'){
  t.skip('isolated Firestore emulator required');return;
 }
 const app=initializeApp({apiKey:'emulator-only',projectId:'demo-exclusions-'+process.pid},
  'interval-exclusions-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',18082);
 const row={operadorId:'op',intervaloId:'interval_1',
  administradorId:'admin',excluidoEm:'2026-12-30T13:00:00.000Z'};
 try{
  const first=createIntervalExclusionsRepository(createFirestoreIntervalExclusionStore(db));
  assert.equal((await first.load()).rows.length,0);
  assert.equal((await first.append([row])).created,1);
  const second=createIntervalExclusionsRepository(createFirestoreIntervalExclusionStore(db));
  assert.deepEqual((await second.load()).rows,[row]);
  assert.equal((await second.append([row])).created,0);
  assert.equal((await second.load()).revision,1);
 }finally{await terminate(db);await deleteApp(app)}
});
