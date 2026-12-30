/** Immutable-page manifest protocol. This is opt-in: the active v1 adapter is unchanged.
 * Stage pages first, then atomically CAS the manifest. Unpublished pages are orphans.
 * Readers verify every page and re-read the manifest before returning a snapshot.
 */
import {createHash,randomUUID} from 'node:crypto';
import {planOperationalPages,verifyOperationalPages,OPERATIONAL_MAX_PAGES} from './firestoreOperationalPartition.ts';
import {stagePagesWithFailureCleanup} from './firestoreManifestCleanup.ts';

export interface PageManifest {schema:2;revision:number;generation:string;rowCount:number;pages:{id:string;bytes:number;sha256:string}[]}
export interface ManifestStore {
 readManifest(collection:string):Promise<unknown>;
 readPage(collection:string,id:string):Promise<unknown>;
 stagePage(collection:string,id:string,rows:Record<string,unknown>[]):Promise<void>;
 deletePage?(collection:string,id:string):Promise<void>;
 publishManifest(collection:string,expectedRevision:number,next:PageManifest):Promise<boolean>;
}
// Firestore map field ordering is not guaranteed across SDK serialization.
const stable=(value:unknown):string=>JSON.stringify(value,(_key,item)=>
 item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const digest=(value:unknown)=>createHash('sha256').update(stable(value)).digest('hex');
/** Limit concurrent reads to avoid burst traffic when a box manifest grows. */
export const MANIFEST_READ_CONCURRENCY=8;
export async function readManifestPagesBounded<T>(
 pages:readonly T[],read:(page:T,index:number)=>Promise<{index:number;rows:Record<string,unknown>[];bytes:number}>
):Promise<Array<{index:number;rows:Record<string,unknown>[];bytes:number}>>{
 const results:Array<{index:number;rows:Record<string,unknown>[];bytes:number}>=new Array(pages.length);
 let cursor=0;
 async function worker(){
  while(cursor<pages.length){
   const index=cursor++;
   results[index]=await read(pages[index],index);
  }
 }
 await Promise.all(Array.from({length:Math.min(pages.length,MANIFEST_READ_CONCURRENCY)},()=>worker()));
 return results;
}

function validateManifest(value:unknown):PageManifest {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('FIRESTORE_MANIFEST_CORRUPT');
 const m=value as PageManifest;
 if(m.schema!==2||!Number.isSafeInteger(m.revision)||m.revision<1||
  !/^[a-f0-9-]{36}$/.test(m.generation)||!Number.isSafeInteger(m.rowCount)||m.rowCount<0||
  !Array.isArray(m.pages)||m.pages.length>OPERATIONAL_MAX_PAGES||
  m.pages.some((p,i)=>!p||p.id!==`${m.generation}_${i}`||!Number.isSafeInteger(p.bytes)||p.bytes<2||p.bytes>450_000||!/^[a-f0-9]{64}$/.test(p.sha256)))
  throw Error('FIRESTORE_MANIFEST_CORRUPT');
 return m;
}
/** Atomic publication for several already staged immutable-page generations.
 * No manifest becomes visible unless every expected revision matches. */
export interface ManifestBatchStore extends ManifestStore {
 publishManifests(changes:ReadonlyArray<{collection:string;expectedRevision:number;next:PageManifest}>):Promise<boolean>;
}
export async function stageManifestBatch(store:ManifestBatchStore, changes:ReadonlyArray<{collection:string;expectedRevision:number;rows:unknown[]}>):Promise<boolean>{
 if(!Array.isArray(changes)||changes.length<2||changes.length>8)throw Error('FIRESTORE_MANIFEST_INVALID_BATCH');
 const seen=new Set<string>();
 const staged: {collection:string;expectedRevision:number;next:PageManifest;pages:ReturnType<typeof planOperationalPages>}[]=[];
 // Validate the complete batch before writing any immutable page.
 for(const change of changes){
  if(!change||typeof change.collection!=='string'||!change.collection||seen.has(change.collection)||
   !Number.isSafeInteger(change.expectedRevision)||change.expectedRevision<0||change.expectedRevision===Number.MAX_SAFE_INTEGER)
   throw Error('FIRESTORE_MANIFEST_INVALID_BATCH');
  seen.add(change.collection);
  const pages=planOperationalPages(change.rows);
  if(pages.length>20)throw Error('FIRESTORE_MANIFEST_TOO_MANY_PAGES_FOR_WRITE');
  const generation=randomUUID();
  staged.push({collection:change.collection,expectedRevision:change.expectedRevision,pages,
   next:{schema:2,revision:change.expectedRevision+1,generation,rowCount:change.rows.length,
    pages:pages.map(p=>({id:`${generation}_${p.index}`,bytes:p.bytes,sha256:digest(p.rows)}))}});
 }
 // Reject stale multi-collection revisions before staging any pages.
 // The final multi-manifest transaction still resolves concurrent writers.
 const current=await Promise.all(staged.map(change=>store.readManifest(change.collection)));
 for(let i=0;i<staged.length;i++){
  const revision=current[i]===null?0:validateManifest(current[i]).revision;
  if(revision!==staged[i].expectedRevision)
   throw Object.assign(Error('FIRESTORE_MANIFEST_CONFLICT'),{code:'FIRESTORE_MANIFEST_CONFLICT'});
 }
 await stagePagesWithFailureCleanup(store,staged.map(change=>change.pages.map(p=>({
  collection:change.collection,id:change.next.pages[p.index].id,
  write:()=>store.stagePage(change.collection,change.next.pages[p.index].id,p.rows)
 }))));
 return store.publishManifests(staged.map(({collection,expectedRevision,next})=>({collection,expectedRevision,next})));
}

export function createManifestRepository(store:ManifestStore,options:{maxWritePages?:number}={}){
 const maxWritePages=options.maxWritePages??20;
 if(!Number.isSafeInteger(maxWritePages)||maxWritePages<1||maxWritePages>OPERATIONAL_MAX_PAGES)
  throw Error('FIRESTORE_MANIFEST_INVALID_PAGE_LIMIT');
 return {
  async load(collection:string):Promise<{revision:number;rows:Record<string,unknown>[]}>{
   const raw=await store.readManifest(collection);
   if(raw===null)return {revision:0,rows:[]};
   const manifest=validateManifest(raw);
   const pages=await readManifestPagesBounded(manifest.pages,async(p,index)=>{
    const rows=await store.readPage(collection,p.id);
    if(!Array.isArray(rows)||digest(rows)!==p.sha256)throw Error('FIRESTORE_MANIFEST_PAGE_CORRUPT');
    return {index,rows,bytes:p.bytes};
   });
   const rows=verifyOperationalPages(pages,manifest.rowCount);
   const again=await store.readManifest(collection);
   if(digest(again)!==digest(manifest))throw Object.assign(Error('FIRESTORE_MANIFEST_CONFLICT'),{code:'FIRESTORE_MANIFEST_CONFLICT'});
   return {revision:manifest.revision,rows};
  },
  async replace(collection:string,expectedRevision:number,rows:unknown[]):Promise<{revision:number;rows:unknown[]}>{
   if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision===Number.MAX_SAFE_INTEGER)throw Error('FIRESTORE_MANIFEST_INVALID_WRITE');
   // Fast-fail stale writers before allocating and staging a new generation.
   // The final publish transaction still handles concurrent races.
   const current=await store.readManifest(collection);
   const currentRevision=current===null?0:validateManifest(current).revision;
   if(currentRevision!==expectedRevision)
    throw Object.assign(Error('FIRESTORE_MANIFEST_CONFLICT'),{code:'FIRESTORE_MANIFEST_CONFLICT'});
   const pages=planOperationalPages(rows);
   // Bound the staging workload. A larger dataset requires a separately reviewed batched protocol.
   if(pages.length>maxWritePages)throw Error('FIRESTORE_MANIFEST_TOO_MANY_PAGES_FOR_WRITE');
   const generation=randomUUID();
   const manifest:PageManifest={schema:2,revision:expectedRevision+1,generation,rowCount:rows.length,pages:pages.map(p=>({id:`${generation}_${p.index}`,bytes:p.bytes,sha256:digest(p.rows)}))};
   await stagePagesWithFailureCleanup(store,[pages.map(p=>({
    collection,id:manifest.pages[p.index].id,write:()=>store.stagePage(collection,manifest.pages[p.index].id,p.rows)
   }))]);
   if(!await store.publishManifest(collection,expectedRevision,manifest))throw Object.assign(Error('FIRESTORE_MANIFEST_CONFLICT'),{code:'FIRESTORE_MANIFEST_CONFLICT'});
   return {revision:manifest.revision,rows};
  }
 };
}
/** Firebase adapter for new, explicitly opted-in manifest collections only. */
export function createFirestoreManifestStore(db:any):ManifestBatchStore {
 const root='_operational_manifest_v2';
 const fenceRoot='_operational_manifest_maintenance';
 const pageRef=async(collection:string,id:string)=>{
  const {doc}=await import('./firestoreBudget.ts');
  return doc(db,root,collection,'pages',id);
 };
 return {
  async readManifest(collection){
   const {doc,getDocFromServer}=await import('./firestoreBudget.ts');
   const snap=await getDocFromServer(doc(db,root,collection));
   return snap.exists()?snap.data():null;
  },
  async readPage(collection,id){
   const {getDocFromServer}=await import('./firestoreBudget.ts');
   const snap=await getDocFromServer(await pageRef(collection,id));
   return snap.exists()?snap.data().rows:null;
  },
  async stagePage(collection,id,rows){
   // Immutable pages must be create-only. A retry may observe an existing
   // page, but it must never silently overwrite a published generation.
   const {runTransaction}=await import('./firestoreBudget.ts');
   const ref=await pageRef(collection,id);
   await runTransaction(db,async tx=>{
    const existing=await tx.get(ref);
    if(existing.exists())throw Error('FIRESTORE_MANIFEST_PAGE_ALREADY_EXISTS');
    tx.set(ref,{rows,createdAtMs:Date.now()});
   });
  },
  async deletePage(collection,id){
   const {deleteDoc}=await import('./firestoreBudget.ts');
   await deleteDoc(await pageRef(collection,id));
  },
  async publishManifests(changes){
   const {doc,runTransaction}=await import('./firestoreBudget.ts');
   return runTransaction(db,async tx=>{
    // Firestore requires all reads before any write.
    const refs=changes.map(c=>doc(db,root,c.collection));
    const fenceRefs=changes.map(c=>doc(db,fenceRoot,c.collection));
    const snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
    const fences=await Promise.all(fenceRefs.map(ref=>tx.get(ref)));
    if(fences.some(s=>s.exists()&&s.data().token!==null))throw Error('FIRESTORE_MANIFEST_MAINTENANCE_LOCKED');
    for(let i=0;i<changes.length;i++){
     const revision=snaps[i].exists()?validateManifest(snaps[i].data()).revision:0;
     if(revision!==changes[i].expectedRevision)return false;
    }
    for(let i=0;i<changes.length;i++)tx.set(refs[i],changes[i].next);
    return true;
   });
  },
  async publishManifest(collection,expectedRevision,next){
   const {doc,runTransaction}=await import('./firestoreBudget.ts');
   return runTransaction(db,async tx=>{
    const ref=doc(db,root,collection),fenceRef=doc(db,fenceRoot,collection);
    const snap=await tx.get(ref),fence=await tx.get(fenceRef);
    if(fence.exists()&&fence.data().token!==null)throw Error('FIRESTORE_MANIFEST_MAINTENANCE_LOCKED');
    const previous=snap.exists()?validateManifest(snap.data()).revision:0;
    if(previous!==expectedRevision)return false;
    tx.set(ref,next);
    return true;
   });
  }
 };
}
