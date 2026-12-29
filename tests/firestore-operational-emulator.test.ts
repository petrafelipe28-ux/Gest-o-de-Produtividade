import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {createOperationalTransferService} from '../server/firestoreOperationalTransfer.ts';
import {createOperationalRemovalService} from '../server/firestoreOperationalRemoval.ts';
import {createAuditedOperationalRemovalService} from '../server/firestoreAuditedOperationalRemoval.ts';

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
  await repo.replace('lancamentos',0,[{id:'l1',separador_id:'origem',caixa:'CX-101',pedido:'PED-201'},{id:'l2',separador_id:'origem',caixa:'CX-102',pedido:'PED-202'}]);
  const result=await service.transfer({ids:['l1'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1});
  assert.equal(result.revision,2);
  await assert.rejects(service.transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l1',separador_id:'destino',caixa:'CX-101',pedido:'PED-201'},{id:'l2',separador_id:'origem',caixa:'CX-102',pedido:'PED-202'}]);
  await service.transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:2});
  assert.equal((await repo.load('lancamentos')).revision,3);
  const removal=createOperationalRemovalService(repo);
  await assert.rejects(removal.remove({ids:['l1','l2'],operatorId:'destino',expectedRevision:2}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  const removed=await removal.remove({ids:['l1'],operatorId:'destino',expectedRevision:3});
  assert.equal(removed.revision,4);
  assert.deepEqual(removed.removed,[{id:'l1',separador_id:'destino',caixa:'CX-101',pedido:'PED-201'}]);
  assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l2',separador_id:'destino',caixa:'CX-102',pedido:'PED-202'}]);
  await assert.rejects(removal.remove({ids:['l2'],operatorId:'origem',expectedRevision:4}),/FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED/);
  assert.equal((await repo.load('lancamentos')).revision,4);
  const audited=createAuditedOperationalRemovalService(repo);
  const input={operationId:'itallo_removal_test_0001',ids:['l2'],operatorId:'destino',expectedRevision:4,expectedAuditRevision:0};
  const first=await audited.remove(input);
  assert.equal(first.replayed,false);
  assert.equal((await repo.load('lancamentos')).revision,5);
  assert.equal((await repo.load('auditorias_retiradas')).revision,1);
  assert.ok(((await repo.load('auditorias_retiradas')).rows[0] as {releasedAliases:Array<{alias:string;ownerId:string}>}).releasedAliases.some(item=>item.alias==='prefix:102'&&item.ownerId==='l2'));
  assert.equal((await audited.remove(input)).replayed,true);
  await assert.rejects(audited.remove({...input,operatorId:'origem'}),/FIRESTORE_OPERATIONAL_REMOVAL_ID_REUSED/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[]);
  assert.equal((await repo.load('auditorias_retiradas')).rows.length,1);
  await assert.rejects(audited.remove({...input,operationId:'itallo_removal_test_0002',expectedRevision:4,expectedAuditRevision:0}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  assert.equal((await repo.load('auditorias_retiradas')).rows.length,1);
  const savedAudit=await repo.load('auditorias_retiradas');
  const corrupted={...(savedAudit.rows[0] as Record<string,unknown>),fingerprint:'0'.repeat(64)};
  await repo.replace('auditorias_retiradas',savedAudit.revision,[corrupted]);
  await assert.rejects(audited.remove(input),/FIRESTORE_OPERATIONAL_CORRUPT_AUDIT/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[]);
  assert.equal((await repo.load('lancamentos')).revision,5);
 }finally{
  await terminate(db);
  await deleteApp(app);
 }
});
