/** Cleanup is allowed only when staging failed BEFORE publication was attempted.
 * Once publication starts, even a reported error may conceal a committed manifest;
 * its pages must be retained for concurrent and delayed readers.
 */
export interface StagedPageWrite {collection:string;id:string;write:()=>Promise<void>}
export interface StagingCleanupStore {deletePage?(collection:string,id:string):Promise<void>}
export async function stagePagesWithFailureCleanup(store:StagingCleanupStore,writes:ReadonlyArray<StagedPageWrite[]>):Promise<void>{
 const tasks=writes.flat();
 // Wait for every write to settle: deleting while an in-flight write is still
 // running could recreate an orphan after cleanup.
 const results=await Promise.allSettled(tasks.map(t=>t.write()));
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
