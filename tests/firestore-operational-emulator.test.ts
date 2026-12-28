import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {createOperationalTransferService} from '../server/firestoreOperationalTransfer.ts';

test('Firestore Emulator: transfer CAS, replay and stale revision',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required; never connect to production');return;}
 const [host,portText]=address.split(':');
 const port=Number(portText);
 if(!host||!Number.isSafeInteger(port)||port<=0)throw Error('INVALID_EMULATOR_HOST');
 const app=initializeApp({apiKey:'emulator-only',authDomain:'demo-firestore-only.firebaseapp.com',projectId:'demo-firestore-only'},'transfer-emulator-'+process.pid);
 const db=getFirestore(app);
 connectFirestoreEmulator(db,host,port);
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const service=createOperationalTransferService(repo);
  const start=await repo.load('lancamentos');
  assert.equal(start.revision,0,'isolated emulator project required');
  await repo.replace('lancamentos',0,[{id:'l1',separador_id:'origem'},{id:'l2',separador_id:'origem'}]);
  const result=await service.transfer({ids:['l1'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1});
  assert.equal(result.revision,2);
  await assert.rejects(service.transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l1',separador_id:'destino'},{id:'l2',separador_id:'origem'}]);
  await service.transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:2});
  assert.equal((await repo.load('lancamentos')).revision,3);
 }finally{
  await terminate(db);
  await deleteApp(app);
 }
});
