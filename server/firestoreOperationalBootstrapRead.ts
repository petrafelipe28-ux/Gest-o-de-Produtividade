import {OPERATIONAL_COLLECTIONS,type OperationalCollection,type OperationalSnapshot} from './firestoreOperationalRepository.ts';

/** Read-only emulator bootstrap verification. No writes and no fallback.
 * A second pass detects revisions changed while the first pass was assembled.
 * This does not provide a globally atomic cross-collection snapshot. */
export async function readStableOperationalBootstrap(
 reader:{loadRequired(name:OperationalCollection):Promise<OperationalSnapshot>}
):Promise<Array<{name:OperationalCollection;snapshot:OperationalSnapshot}>>{
 const read=()=>Promise.all(OPERATIONAL_COLLECTIONS.map(async name=>({name,snapshot:await reader.loadRequired(name)})));
 const first=await read();
 const second=await read();
 for(let i=0;i<first.length;i++){
  if(first[i].snapshot.revision!==second[i].snapshot.revision||
     JSON.stringify(first[i].snapshot.rows)!==JSON.stringify(second[i].snapshot.rows))
   throw Error('FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED');
 }
 return second;
}
