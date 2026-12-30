/** Durable Firestore-only exclusions of calculated beep intervals.
 * A single compare-and-swap document is used while the ledger remains bounded.
 * Never acknowledges an exclusion from RAM alone. */
export interface IntervalExclusion {
 operadorId:string;intervaloId:string;excluidoEm:string;administradorId:string;
}
export interface IntervalExclusionSnapshot {revision:number;rows:IntervalExclusion[]}
export interface IntervalExclusionStore {
 read():Promise<unknown>;
 compareAndSwap(expectedRevision:number,next:IntervalExclusionSnapshot):Promise<boolean>;
}
export const EXCLUSION_DOCUMENT_MAX_BYTES=650000;
const key=(row:IntervalExclusion)=>JSON.stringify([row.operadorId,row.intervaloId]);
function valid(row:unknown):row is IntervalExclusion {
 if(!row||typeof row!=='object'||Array.isArray(row))return false;
 const r=row as Record<string,unknown>;
 return typeof r.operadorId==='string'&&!!r.operadorId&&
  typeof r.intervaloId==='string'&&!!r.intervaloId&&
  typeof r.administradorId==='string'&&!!r.administradorId&&
  typeof r.excluidoEm==='string'&&Number.isFinite(Date.parse(r.excluidoEm));
}
export function validateIntervalExclusions(value:unknown):IntervalExclusionSnapshot{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('FIRESTORE_EXCLUSIONS_CORRUPT');
 const data=value as Record<string,unknown>;
 if(!Number.isSafeInteger(data.revision)||(data.revision as number)<0||
  !Array.isArray(data.rows)||data.rows.some(row=>!valid(row))||
  new Set((data.rows as IntervalExclusion[]).map(key)).size!==data.rows.length||
  Buffer.byteLength(JSON.stringify(value),'utf8')>EXCLUSION_DOCUMENT_MAX_BYTES)
  throw Error('FIRESTORE_EXCLUSIONS_CORRUPT');
 return {revision:data.revision as number,rows:data.rows as IntervalExclusion[]};
}
export function createIntervalExclusionsRepository(store:IntervalExclusionStore){
 return {
  async load():Promise<IntervalExclusionSnapshot>{
   const raw=await store.read();
   return raw===null?{revision:0,rows:[]}:validateIntervalExclusions(raw);
  },
  async append(rows:readonly IntervalExclusion[]):Promise<{created:number;snapshot:IntervalExclusionSnapshot}>{
   if(!Array.isArray(rows)||!rows.length||rows.some(row=>!valid(row))||
    new Set(rows.map(key)).size!==rows.length)
    throw Error('FIRESTORE_EXCLUSIONS_INVALID_WRITE');
   const prior=await this.load();
   const seen=new Set(prior.rows.map(key));
   const added=rows.filter(row=>!seen.has(key(row)));
   if(!added.length)return {created:0,snapshot:prior};
   if(prior.revision===Number.MAX_SAFE_INTEGER)throw Error('FIRESTORE_EXCLUSIONS_REVISION_EXHAUSTED');
   const next={revision:prior.revision+1,rows:[...prior.rows,...added]};
   if(Buffer.byteLength(JSON.stringify(next),'utf8')>EXCLUSION_DOCUMENT_MAX_BYTES)
    throw Error('FIRESTORE_EXCLUSIONS_TOO_LARGE');
   if(!await store.compareAndSwap(prior.revision,next))
    throw Object.assign(Error('FIRESTORE_EXCLUSIONS_CONFLICT'),
     {code:'FIRESTORE_EXCLUSIONS_CONFLICT',statusCode:409});
   return {created:added.length,snapshot:next};
  }
 };
}
export function createFirestoreIntervalExclusionStore(db:any):IntervalExclusionStore{
 const ref=async()=>{
  const {doc}=await import('./firestoreBudget.ts');
  return doc(db,'config','interval_exclusions_firestore_only_v1');
 };
 return {
  async read(){
   const {getDocFromServer}=await import('./firestoreBudget.ts');
   const snap=await getDocFromServer(await ref());
   return snap.exists()?snap.data():null;
  },
  async compareAndSwap(expectedRevision,next){
   const {runTransaction}=await import('./firestoreBudget.ts');
   return runTransaction(db,async tx=>{
    const reference=await ref();
    const snap=await tx.get(reference);
    const prior=snap.exists()?validateIntervalExclusions(snap.data()):{revision:0,rows:[]};
    if(prior.revision!==expectedRevision)return false;
    tx.set(reference,next);
    return true;
   });
  }
 };
}
