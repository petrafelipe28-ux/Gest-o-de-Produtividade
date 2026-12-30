import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate,doc,getDocFromServer} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {createHash} from 'node:crypto';
const event=(pedido:string,operacao:'UPSERT'|'DELETE')=>{
 const value={pedido,operacao,tipo_evento:operacao==='UPSERT'?'LANCAMENTO_EXPEDICAO':'LANCAMENTO_EXCLUIDO',itens:1};
 return {...value,chave_evento:createHash('sha256').update(JSON.stringify(value)).digest('hex')};
};
test('Firestore emulator: DELETE commits atomically without overwriting held UPSERT',async t=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'){t.skip('isolated emulator required');return;}
 const app=initializeApp({apiKey:'emulator-only',projectId:'demo-delete-outbox-'+process.pid},'delete-outbox-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',18082);
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const upsert=event('PED-1','UPSERT'),deletion=event('PED-1','DELETE');
  await repo.replaceBatch([{collection:'lancamentos',expectedRevision:0,rows:[{id:'l1',pedido:'PED-1'}]},{collection:'tempos_operacao',expectedRevision:0,rows:[]}],[{pedido:upsert.pedido,chave_evento:upsert.chave_evento,event:upsert}]);
  await repo.replaceBatch([{collection:'lancamentos',expectedRevision:1,rows:[]},{collection:'tempos_operacao',expectedRevision:1,rows:[]}],[{pedido:deletion.pedido,chave_evento:deletion.chave_evento,event:deletion}]);
  assert.equal((await repo.load('lancamentos')).rows.length,0);
  assert.equal((await getDocFromServer(doc(db,'_sharepoint_outbox','PED-1'))).data()?.chave_evento,upsert.chave_evento);
  const held=await getDocFromServer(doc(db,'_sharepoint_delete_outbox','PED-1'));
  assert.equal(held.data()?.chave_evento,deletion.chave_evento);
  assert.equal(held.data()?.status,'permanent');
  await assert.rejects(repo.replaceBatch([{collection:'lancamentos',expectedRevision:2,rows:[]},{collection:'tempos_operacao',expectedRevision:2,rows:[]}],[{pedido:'PED-1',chave_evento:deletion.chave_evento,event:{...deletion,itens:2}}]),/FIRESTORE_OUTBOX_EVENT_CONFLICT/);
  assert.equal((await repo.load('lancamentos')).revision,2);
 }finally{await terminate(db);await deleteApp(app);}
});
