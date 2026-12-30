/** Conservative maintenance-only collector for immutable manifest pages.
 * A caller MUST establish global writer AND reader quiescence externally before
 * requesting deletion. An age threshold alone cannot protect a slow reader or
 * a writer which staged pages but has not published its manifest yet.
 */
import type {MaintenanceFenceStore} from './firestoreManifestMaintenanceLock.ts';
import type {PageManifest} from './firestoreOperationalManifest.ts';

export interface ManifestPageInventory {
 id:string;
 createdAtMs:number|null;
}
export interface ManifestGarbageStore {
 readManifest(collection:string):Promise<unknown>;
 listPageInventory(collection:string):Promise<ManifestPageInventory[]>;
 deletePage(collection:string,id:string):Promise<void>;
}
export interface ManifestGarbageCandidate {id:string;createdAtMs:number;ageMs:number}
export interface ManifestGarbageReport {
 collection:string;
 candidates:ManifestGarbageCandidate[];
 retained:number;
 deleted:string[];
 dryRun:boolean;
}
const PAGE_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9]+$/;
function activeIds(raw:unknown):Set<string>{
 if(raw===null)return new Set();
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('FIRESTORE_GC_INVALID_MANIFEST');
 const m=raw as PageManifest;
 if(m.schema!==2||!Array.isArray(m.pages)||!m.pages.every(p=>p&&typeof p.id==='string'&&PAGE_ID.test(p.id)))
  throw Error('FIRESTORE_GC_INVALID_MANIFEST');
 return new Set(m.pages.map(p=>p.id));
}
export async function collectOldManifestPages(store:ManifestGarbageStore,options:{
 collection:string;nowMs:number;minAgeMs:number;dryRun?:boolean;
 /** Set only after stopping ALL writers, readers and pending publications. */
 globallyQuiescent?:boolean;
 maintenanceFence?:{store:MaintenanceFenceStore;token:string};
}):Promise<ManifestGarbageReport>{
 const {collection,nowMs,minAgeMs}=options;
 if(!collection||!Number.isSafeInteger(nowMs)||nowMs<0||!Number.isSafeInteger(minAgeMs)||minAgeMs<86_400_000)
  throw Error('FIRESTORE_GC_INVALID_OPTIONS');
 const dryRun=options.dryRun!==false;
 if(!dryRun&&!options.globallyQuiescent)throw Error('FIRESTORE_GC_REQUIRES_GLOBAL_QUIESCENCE');
 if(!dryRun&&(!options.maintenanceFence||!await options.maintenanceFence.store.verify(collection,options.maintenanceFence.token)))
  throw Error('FIRESTORE_GC_REQUIRES_MAINTENANCE_FENCE');
 const before=activeIds(await store.readManifest(collection));
 const inventory=await store.listPageInventory(collection);
 const candidates:ManifestGarbageCandidate[]=[];
 let retained=0;
 const seen=new Set<string>();
 for(const page of inventory){
  if(!page||typeof page.id!=='string'||!PAGE_ID.test(page.id)||seen.has(page.id))throw Error('FIRESTORE_GC_INVALID_INVENTORY');
  seen.add(page.id);
  if(before.has(page.id)||page.createdAtMs===null||!Number.isSafeInteger(page.createdAtMs)||page.createdAtMs<0||page.createdAtMs>nowMs||nowMs-page.createdAtMs<minAgeMs){retained++;continue;}
  candidates.push({id:page.id,createdAtMs:page.createdAtMs,ageMs:nowMs-page.createdAtMs});
 }
 const after=activeIds(await store.readManifest(collection));
 if(before.size!==after.size||[...before].some(id=>!after.has(id)))throw Error('FIRESTORE_GC_MANIFEST_CHANGED');
 const deleted:string[]=[];
 if(!dryRun){
  // The caller's global maintenance lock must remain held through this loop.
  for(const candidate of candidates){
   if(!await options.maintenanceFence!.store.verify(collection,options.maintenanceFence!.token))throw Error('FIRESTORE_GC_MAINTENANCE_FENCE_LOST');
   await store.deletePage(collection,candidate.id);
   deleted.push(candidate.id);
  }
 }
 return {collection,candidates,retained,deleted,dryRun};
}

/** Maintenance adapter; not called by application startup or request handlers. */
export function createFirestoreManifestGarbageStore(db:any):ManifestGarbageStore {
 const root='_operational_manifest_v2';
 return {
  async readManifest(collection){
   const {doc,getDocFromServer}=await import('./firestoreBudget.ts');
   const snap=await getDocFromServer(doc(db,root,collection));
   return snap.exists()?snap.data():null;
  },
  async listPageInventory(collection){
   const {collection:firestoreCollection}=await import('firebase/firestore');
   const {getDocsFromServer}=await import('./firestoreBudget.ts');
   const snaps=await getDocsFromServer(firestoreCollection(db,root,collection,'pages'));
   return snaps.docs.map(snap=>({id:snap.id,createdAtMs:Number.isSafeInteger(snap.data().createdAtMs)?snap.data().createdAtMs:null}));
  },
  async deletePage(collection,id){
   const {doc,deleteDoc}=await import('./firestoreBudget.ts');
   await deleteDoc(doc(db,root,collection,'pages',id));
  }
 };
}
