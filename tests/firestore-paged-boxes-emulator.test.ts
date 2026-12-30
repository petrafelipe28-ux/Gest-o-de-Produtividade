import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate,doc,getDocFromServer} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {createFirestoreManifestStore} from '../server/firestoreOperationalManifest.ts';
import {createPagedBoxesStorage} from '../server/firestorePagedBoxes.ts';

/** Uses only the isolated Firestore emulator. It intentionally never connects to cloud. */
test('Firestore emulator: immutable box pages publish atomically and reject stale revisions',async(t)=>{
 const host=process.env.FIRESTORE_EMULATOR_HOST;
 if(host!=='127.0.0.1:18082'){t.skip('isolated Firestore emulator required');return;}
 const id='demo-paged-boxes-'+process.pid;
 const app=initializeApp({apiKey:'emulator-only',projectId:id},'paged-boxes-'+process.pid);
 const db=getFirestore(app);
 connectFirestoreEmulator(db,'127.0.0.1',18082);
 try{
  const legacy=createFirestoreOperationalStorage(db);
  const store=createFirestoreManifestStore(db);
  const repo=createOperationalRepository(createPagedBoxesStorage(legacy,store));
  // Published pages are immutable: even an explicit duplicate staging call
  // must fail rather than replace a page used by a live reader.
  await store.stagePage('caixas_base','immutable_probe_0',[{id:'original'}]);
  await assert.rejects(
   store.stagePage('caixas_base','immutable_probe_0',[{id:'overwritten'}]),
   /FIRESTORE_MANIFEST_PAGE_ALREADY_EXISTS/
  );
  assert.deepEqual(await store.readPage('caixas_base','immutable_probe_0'),[{id:'original'}]);
  await assert.rejects(repo.loadRequired('caixas_base'),{code:'FIRESTORE_OPERATIONAL_REQUIRED_MISSING'});
  // >20 pages: prove real SDK staging is not limited by the legacy batch cap.
  const rows=Array.from({length:2500},(_,n)=>({
   id:'B'+n,caixa:'CX'+n,pedido:'PED'+n,itens:1,
   descricao:'a'.repeat(4200)
  }));
  const created=await repo.replace('caixas_base',0,rows);
  assert.equal(created.revision,1);
  assert.equal((await repo.loadRequired('caixas_base')).rows.length,2500);
  const manifest=await getDocFromServer(doc(db,'_operational_manifest_v2','caixas_base'));
  assert.equal(manifest.exists(),true);
  assert.ok(manifest.data()?.pages?.length>20);
  await assert.rejects(repo.replace('caixas_base',0,[{id:'stale'}]),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
  const modified=[...rows];
  modified[0]={...modified[0],itens:2};
  await repo.replace('caixas_base',1,modified);
  const after=await repo.loadRequired('caixas_base');
  assert.equal(after.revision,2);
  assert.equal((after.rows[0] as {itens:number}).itens,2);
  const old=await getDocFromServer(doc(db,'_operational_v1','caixas_base'));
  assert.equal(old.exists(),false,'paged authority must not silently create a giant legacy document');
 }finally{
  await terminate(db);await deleteApp(app);
 }
});
