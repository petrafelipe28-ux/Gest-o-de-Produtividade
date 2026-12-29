import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,getDocFromServer,runTransaction,setDoc,terminate} from 'firebase/firestore';
import {planCompactBoxPromotion,publishBoxCandidate,type PromotionStore} from '../server/firestoreBoxesPromotion.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
test('emulator: candidate is restartable and rejects changed or corrupt source',async t=>{
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'||process.env.GCLOUD_PROJECT!=='demo-firestore-only'){t.skip('isolated emulator required');return;}
 const app=initializeApp({projectId:'demo-firestore-only',apiKey:'emulator-only'},'promotion-test');
 const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',18082);
 const store:PromotionStore={
  async read(path){const s=await getDocFromServer(doc(db,path));return s.exists()?s.data():null},
  async transaction(fn){return runTransaction(db,async trx=>fn({
   async read(path){const s=await trx.get(doc(db,path));return s.exists()?s.data():null},
   create(path,value){trx.set(doc(db,path),value as Record<string,unknown>)}
  }))}
 };
 try{
  const payload=JSON.stringify([{kind:'base',row:{id:'box-a',caixa:'CX-01',pedido:'PED-01',itens:4}}]),checksum=hash(payload);
  const digest=hash(JSON.stringify({base:['base-rev','1'],overlay:['overlay-rev','0','base-rev','0'],parts:[[1,checksum]]}));
  const manifest={digest,status:'preliminary_verified',source:'redis_durable_plus_additive_overlay',count:1,parts:1,baseRevision:'base-rev',overlayRevision:'overlay-rev',baseCount:1,overlayCount:0};
  const part={payload,checksum,count:1,index:0,snapshot:digest};
  const source=`_migration_compact_caixas/${digest}`;
  await setDoc(doc(db,source),manifest);await setDoc(doc(db,`${source}-p0`),part);
  const output=execFileSync(process.execPath,['--import','tsx','scripts/firestore-box-promotion-emulator.ts',`--compact-id=${digest}`,'--overlay-receipts=0'],{encoding:'utf8',env:{...process.env,FIREBASE_PROJECT_ID:'demo-firestore-only'}});
  assert.equal(JSON.parse(output).mode,'dry_run');
  const plan=await planCompactBoxPromotion(store,digest,0);
  const target=`_canonical_caixas_snapshots/${plan.snapshot.manifest.digest}`;
  assert.equal(await store.read(target),null,'dry run must not publish');
  await assert.rejects(planCompactBoxPromotion(store,digest,1),/MIGRATION_COMPACT_INVALID|compacta/i);
  let count=0;
  const interrupted:PromotionStore={...store,async transaction(fn){const result=await store.transaction(fn);if(++count===1)throw Error('SIMULATED_INTERRUPTION');return result;}};
  await assert.rejects(publishBoxCandidate(interrupted,plan),/SIMULATED_INTERRUPTION/);
  assert.equal(await store.read(target),null,'partial parts cannot expose a manifest');
  await setDoc(doc(db,source),{...manifest,baseRevision:'changed'});
  await assert.rejects(publishBoxCandidate(store,plan),/PROMOTION_SOURCE_CHANGED/);
  assert.equal(await store.read(target),null);
  await setDoc(doc(db,source),manifest);
  const outcomes=await Promise.all([publishBoxCandidate(store,plan),publishBoxCandidate(store,plan)]);
  assert.equal(outcomes[0].output,1);assert.equal(outcomes[1].authorityPublished,false);
  assert.deepEqual(await store.read(target),plan.snapshot.manifest);
  assert.deepEqual(await store.read(`${target}-p0`),plan.snapshot.parts[0]);
 }finally{await terminate(db);await deleteApp(app);}
});
