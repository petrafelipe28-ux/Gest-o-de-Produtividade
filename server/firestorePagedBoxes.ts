/** Box-only immutable manifest adapter. Opt-in while testing in the Firestore
 * emulator: production authority and source freshness are separate prerequisites.
 * A write stages all pages, then CAS-publishes one manifest; it never mutates
 * published pages. A failed CAS leaves harmless unreferenced staged pages.
 */
import {createManifestRepository,type ManifestStore} from './firestoreOperationalManifest.ts';
import type {OperationalStorage,OperationalSnapshot,OperationalCollection} from './firestoreOperationalRepository.ts';
const BOX='caixas_base' as const;
export function createPagedBoxesStorage(legacy:OperationalStorage,store:ManifestStore):OperationalStorage{
 const manifest=createManifestRepository(store,{maxWritePages:100});
 // Never accept a mixed legacy/manifest authority. This also applies to batch
 // workflows that do not mention boxes, since they may otherwise proceed while
 // the box authority is ambiguous.

 const partitionedCollections=new Set<OperationalCollection>([...(legacy.partitionedCollections||[]),BOX]);
 const guard=async()=>{
  if(await legacy.read(BOX)!==null)throw Error('FIRESTORE_BOX_MANIFEST_LEGACY_PRESENT');
 };
 return {
  partitionedCollections,
  async read(collection){
   if(collection!==BOX){await guard();return legacy.read(collection);}
   await guard();
   const result=await manifest.load(BOX);
   return result.revision?result:null;
  },
  async compareAndSwap(collection,expectedRevision,next:OperationalSnapshot){
   if(collection!==BOX){await guard();return legacy.compareAndSwap(collection,expectedRevision,next);}
   await guard();
   if(next.revision!==expectedRevision+1)throw Error('FIRESTORE_BOX_MANIFEST_REVISION_INVALID');
   try{await manifest.replace(BOX,expectedRevision,next.rows);return true;}
   catch(e){if((e as {code?:string})?.code==='FIRESTORE_MANIFEST_CONFLICT')return false;throw e;}
  },
  async compareAndSwapBatch(changes){
   if(changes.some(x=>x.collection===BOX))throw Error('FIRESTORE_BOX_MANIFEST_BATCH_UNAVAILABLE');
   await guard();
   if(!legacy.compareAndSwapBatch)throw Error('FIRESTORE_OPERATIONAL_BATCH_UNAVAILABLE');
   return legacy.compareAndSwapBatch(changes);
  },
  async compareAndSwapBatchWithOutbox(changes,events){
   if(changes.some(x=>x.collection===BOX))throw Error('FIRESTORE_BOX_MANIFEST_OUTBOX_BATCH_UNAVAILABLE');
   await guard();
   if(!legacy.compareAndSwapBatchWithOutbox)throw Error('FIRESTORE_OUTBOX_ATOMIC_BATCH_UNAVAILABLE');
   return legacy.compareAndSwapBatchWithOutbox(changes,events);
  }
 };
}
/** Never enable in a migrated or production Firestore project by accident. */
/** Read the already published production box manifest only when the exact cloud target is selected. */
export function pagedBoxesProductionRequested(env:NodeJS.ProcessEnv=process.env):boolean{
 if(env.FIRESTORE_ONLY!=='true'&&env.FIRESTORE_BACKEND_TARGET!=='cd-produtividade')return false;
 if(env.FIRESTORE_PAGED_BOXES_PRODUCTION==='false')throw Error('FIRESTORE_PAGED_BOXES_PRODUCTION_DISABLED');
 if(env.FIRESTORE_ONLY!=='true'||env.FIRESTORE_BACKEND_TARGET!=='cd-produtividade'||
  env.FIRESTORE_BACKEND_ALLOW_CLOUD!=='true'||env.FIRESTORE_BACKEND_PROJECT_ID!=='cd-produtividade'||
  env.FIRESTORE_BACKEND_DATABASE_ID!=='(default)'||
  env.FIRESTORE_BACKEND_UID!=='PLBc4nourMW6OsxipJWzVPop3Qg2'||
  !env.FIRESTORE_BACKEND_API_KEY?.trim()||env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST)
  throw Error('FIRESTORE_PAGED_BOXES_PRODUCTION_TARGET_INVALID');
 return true;
}
export function pagedBoxesEmulatorRequested(env:NodeJS.ProcessEnv=process.env):boolean{
 if(env.FIRESTORE_PAGED_BOXES_EMULATOR!=='true')return false;
 if(env.FIRESTORE_ONLY!=='true'||env.FIREBASE_PROJECT_ID!=='demo-cd-validation'||
  env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082')
  throw Error('FIRESTORE_PAGED_BOXES_REQUIRES_ISOLATED_EMULATOR');
 return true;
}
