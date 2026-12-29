import {OPERATIONAL_COLLECTIONS,type OperationalCollection,type OperationalSnapshot} from './firestoreOperationalRepository.ts';

// Preserve row order while ignoring incidental Firestore object property ordering.
const stable=(value:unknown):string=>JSON.stringify(value,(_key,item)=>
 item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);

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
     stable(first[i].snapshot.rows)!==stable(second[i].snapshot.rows))
   throw Error('FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED');
 }
 return second;
}

/** Revalidate every operational collection after optional candidate and identity
 * recovery, before RAM publication. Does not imply a globally atomic snapshot. */
export async function assertOperationalBootstrapUnchanged(
 reader:{loadRequired(name:OperationalCollection):Promise<OperationalSnapshot>},
 previous:ReadonlyArray<{name:OperationalCollection;snapshot:OperationalSnapshot}>
):Promise<void>{
 const current=await readStableOperationalBootstrap(reader);
 if(previous.length!==current.length||
    current.some((row,i)=>row.name!==previous[i].name||
      row.snapshot.revision!==previous[i].snapshot.revision||
      stable(row.snapshot.rows)!==stable(previous[i].snapshot.rows)))
  throw Error('FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED');
}
