/** Explicit emulator-only activation of immutable-page manifests.
 * Confirmation writes require all three collections in one atomic manifest transaction. */
import {createManifestRepository,stageManifestBatch,type ManifestBatchStore} from './firestoreOperationalManifest.ts';
import type {OperationalCollection,OperationalStorage} from './firestoreOperationalRepository.ts';

const confirmationCollections=new Set<OperationalCollection>(['lancamentos','tempos_operacao','confirmacoes_lancamentos']);
const resetCollections=new Set<OperationalCollection>(['tempos_operacao','reinicios_produtividade','estados_atividade','separadores']);
const editCollections=new Set<OperationalCollection>(['lancamentos','separadores']);
function exactBatch(changes:ReadonlyArray<{collection:OperationalCollection}>, expected:ReadonlySet<OperationalCollection>):boolean {
 return changes.length===expected.size&&changes.every(change=>expected.has(change.collection))&&new Set(changes.map(change=>change.collection)).size===expected.size;
}
export function createManifestAwareStorage(legacy:OperationalStorage,store:ManifestBatchStore,enabled:boolean,confirmations=false,resets=false):OperationalStorage {
 if(!enabled)return legacy;
 const manifest=createManifestRepository(store);
 const selected=new Set<OperationalCollection>(['separadores']);
 if(confirmations)for(const collection of confirmationCollections)selected.add(collection);
 if(resets){
  if(!confirmations)throw Error('FIRESTORE_MANIFEST_RESETS_REQUIRE_CONFIRMATIONS');
  for(const collection of resetCollections)selected.add(collection);
 }
 async function assertNoLegacy(collection:OperationalCollection):Promise<void>{
  if(await legacy.read(collection)!==null)throw Error('FIRESTORE_MANIFEST_LEGACY_DATA_PRESENT');
 }
 return {
  partitionedCollections:selected,
  async read(collection){
   if(!selected.has(collection))return legacy.read(collection);
   await assertNoLegacy(collection);
   const result=await manifest.load(collection);
   return result.revision===0?null:result;
  },
  async compareAndSwap(collection,expectedRevision,next){
   if(!selected.has(collection))return legacy.compareAndSwap(collection,expectedRevision,next);
   await assertNoLegacy(collection);
   try{await manifest.replace(collection,expectedRevision,next.rows);return true;}
   catch(error){if((error as {code?:string})?.code==='FIRESTORE_MANIFEST_CONFLICT')return false;throw error;}
  },
  async compareAndSwapBatch(changes){
   const partitioned=changes.filter(c=>selected.has(c.collection));
   if(partitioned.length===0){
    if(!legacy.compareAndSwapBatch)throw Error('FIRESTORE_OPERATIONAL_BATCH_UNAVAILABLE');
    return legacy.compareAndSwapBatch(changes);
   }
   if(partitioned.length!==changes.length)throw Error('FIRESTORE_MANIFEST_BATCH_NOT_SUPPORTED');
   // Only complete, known atomic workflows may publish a manifest batch.
   if(!(confirmations&&exactBatch(changes,confirmationCollections))&&
      !(confirmations&&exactBatch(changes,editCollections))&&
      !(resets&&exactBatch(changes,resetCollections)))
    throw Error('FIRESTORE_MANIFEST_BATCH_NOT_SUPPORTED');
   for(const change of changes)await assertNoLegacy(change.collection);
   return stageManifestBatch(store,changes.map(c=>({collection:c.collection,expectedRevision:c.expectedRevision,rows:c.next.rows})));
  }
 };
}
export function manifestActivationRequested(env:NodeJS.ProcessEnv=process.env):boolean {
 const requested=env.FIRESTORE_MANIFEST_V2_SEPARADORES==='true'||env.FIRESTORE_MANIFEST_V2_CONFIRMATIONS==='true'||env.FIRESTORE_MANIFEST_V2_RESETS==='true';
 if(!requested)return false;
 if(env.FIRESTORE_ONLY!=='true'||env.FIREBASE_PROJECT_ID!=='demo-cd-validation'||env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082')
  throw Error('FIRESTORE_MANIFEST_ACTIVATION_REQUIRES_EMULATOR');
 if(env.FIRESTORE_MANIFEST_V2_RESETS==='true'&&env.FIRESTORE_MANIFEST_V2_CONFIRMATIONS!=='true')
  throw Error('FIRESTORE_MANIFEST_RESETS_REQUIRE_CONFIRMATIONS');
 if(env.FIRESTORE_MANIFEST_V2_CONFIRMATIONS==='true'&&env.FIRESTORE_MANIFEST_V2_SEPARADORES!=='true')
  throw Error('FIRESTORE_MANIFEST_CONFIRMATIONS_REQUIRES_SEPARADORES');
 return true;
}
