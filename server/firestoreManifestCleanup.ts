/** Cleanup is allowed only when staging failed BEFORE publication was attempted.
 * Once publication starts, even a reported error may conceal a committed manifest;
 * its pages must be retained for concurrent and delayed readers.
 */
export interface StagedPageWrite {collection:string;id:string;write:()=>Promise<void>}
export interface StagingCleanupStore {deletePage?(collection:string,id:string):Promise<void>}
export const MANIFEST_STAGE_CONCURRENCY=8;
export async function stagePagesWithFailureCleanup(store:StagingCleanupStore,writes:ReadonlyArray<StagedPageWrite[]>):Promise<void>{
 const tasks=writes.flat();
 // Bound concurrent Firestore RPCs: a 100-page generation must not open 100
 // simultaneous network writes. Once started, wait for ALL workers to settle.
 const results:PromiseSettledResult<void>[] = new Array(tasks.length);
 let cursor=0;
 async function worker(){
  while(cursor<tasks.length){
   const index=cursor++;
   try{await tasks[index].write();results[index]={status:'fulfilled',value:undefined};}
   catch(reason){results[index]={status:'rejected',reason};}
  }
 }
 await Promise.all(Array.from({length:Math.min(tasks.length,MANIFEST_STAGE_CONCURRENCY)},()=>worker()));
 const failure=results.find((r):r is PromiseRejectedResult=>r.status==='rejected');
 if(!failure)return;
 // Only pages with confirmed successful staging are eligible. An uncertain
 // failed write may have reached Firestore and is left for later audit.
 if(store.deletePage){
  await Promise.allSettled(tasks.filter((_,i)=>results[i].status==='fulfilled')
   .map(t=>store.deletePage!(t.collection,t.id)));
 }
 throw failure.reason;
}
