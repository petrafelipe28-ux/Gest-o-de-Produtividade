import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage,OPERATIONAL_COLLECTIONS} from '../server/firestoreOperationalRepository.ts';
import {createFirestoreManifestStore} from '../server/firestoreOperationalManifest.ts';
import {createPagedBoxesStorage} from '../server/firestorePagedBoxes.ts';
import {readStableOperationalBootstrap} from '../server/firestoreOperationalBootstrapRead.ts';

test('Firestore emulator: a fresh application recovers the committed operational snapshots without Redis',async t=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'){
  t.skip('isolated emulator required');return;
 }
 const project='demo-restart-recovery-'+process.pid;
 const connect=(name:string)=>{
  const app=initializeApp({apiKey:'emulator-only',projectId:project},name);
  const db=getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',18082);
  const repository=createOperationalRepository(createPagedBoxesStorage(createFirestoreOperationalStorage(db),createFirestoreManifestStore(db)));
  return {app,db,repository};
 };
 const writer=connect('restart-writer-'+process.pid);
 const boxes=[{id:'box1',caixa:'0000000001',pedido:'000000001',itens:2}];
 const launches=[{id:'launch1',caixa:'0000000001',pedido:'000000001',separador_id:'op1'}];
 try{
  await writer.repository.replace('caixas_base',0,boxes);
  for(const name of OPERATIONAL_COLLECTIONS){
   if(name==='caixas_base')continue;
   await writer.repository.replace(name,0,name==='lancamentos'?launches:name==='separadores'?[{id:'op1',nome:'Operador',ativo:true}]:[]);
  }
 }finally{await terminate(writer.db);await deleteApp(writer.app);}
 const reader=connect('restart-reader-'+process.pid);
 try{
  const recovered=await readStableOperationalBootstrap(reader.repository);
  assert.equal(recovered.length,OPERATIONAL_COLLECTIONS.length);
  assert.deepEqual(recovered.find(x=>x.name==='caixas_base')?.snapshot.rows,boxes);
  assert.deepEqual(recovered.find(x=>x.name==='lancamentos')?.snapshot.rows,launches);
  assert.ok(recovered.every(x=>x.snapshot.revision===1));
 }finally{await terminate(reader.db);await deleteApp(reader.app);}
});
