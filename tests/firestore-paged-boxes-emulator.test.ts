import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {planReconciledBoxPromotion} from '../server/firestoreBoxPromotionPlan.ts';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate,doc,getDocFromServer} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {createFirestoreManifestStore} from '../server/firestoreOperationalManifest.ts';
import {createPagedBoxesStorage} from '../server/firestorePagedBoxes.ts';
import {readStableOperationalBootstrap,assertOperationalBootstrapUnchanged} from '../server/firestoreOperationalBootstrapRead.ts';
import {OPERATIONAL_COLLECTIONS} from '../server/firestoreOperationalRepository.ts';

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
  // Feed a reconciled-candidate-style source through the exact promotion
  // planner before publishing via the real Firestore manifest adapter.
  const stable=(value:unknown)=>JSON.stringify(value,(_key,item)=>
   item&&typeof item==='object'&&!Array.isArray(item)
    ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const hash=(value:unknown)=>createHash('sha256').update(stable(value)).digest('hex');
  const sourcePages=[rows.slice(0,1200),rows.slice(1200)];
  const sorted=[...rows].sort((a,b)=>a.id.localeCompare(b.id));
  const sourceDigest='a'.repeat(64),baseRevision='emulator-base',overlayRevision='emulator-overlay';
  const candidateDigest=hash({source:sourceDigest,baseRevision,overlayRevision,
   overlayReceipts:0,boxes:hash(sorted)});
  const plan=planReconciledBoxPromotion({sourceDigest,candidateDigest,baseRevision,
   overlayRevision,overlayReceipts:0,boxCount:rows.length,pageHashes:sourcePages.map(hash)},sourcePages);
  assert.ok(plan.operationalPages>20);
  const created=await repo.replace('caixas_base',0,plan.rows);
  assert.equal(created.revision,1);
  assert.equal((await repo.loadRequired('caixas_base')).rows.length,2500);
  const manifest=await getDocFromServer(doc(db,'_operational_manifest_v2','caixas_base'));
  assert.equal(manifest.exists(),true);
  assert.ok(manifest.data()?.pages?.length>20);
  // Exercise the actual ten-collection startup recovery with a paginated box
  // manifest and nine legacy operational snapshots. No RAM-only fallback.
  for(const name of OPERATIONAL_COLLECTIONS){
   if(name==='caixas_base')continue;
   await repo.replace(name,0,name==='separadores'?[{id:'op1',nome:'Operador',ativo:true}]:[]);
  }
  const recovered=await readStableOperationalBootstrap(repo);
  assert.equal(recovered.length,OPERATIONAL_COLLECTIONS.length);
  assert.equal(recovered.find(x=>x.name==='caixas_base')?.snapshot.rows.length,2500);
  assert.deepEqual(recovered.find(x=>x.name==='separadores')?.snapshot.rows,[{id:'op1',nome:'Operador',ativo:true}]);
  await assertOperationalBootstrapUnchanged(repo,recovered);
  const roster=await repo.load('separadores');
  await repo.replace('separadores',roster.revision,[{id:'op1',nome:'Alterado',ativo:true}]);
  await assert.rejects(assertOperationalBootstrapUnchanged(repo,recovered),/FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED/);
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
