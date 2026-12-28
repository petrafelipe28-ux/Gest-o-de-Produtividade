import type {OperationalCollection,OperationalSnapshot} from './firestoreOperationalRepository.ts';
import {createOperationalRepository} from './firestoreOperationalRepository.ts';

type Repo=ReturnType<typeof createOperationalRepository>;
type Row=Record<string,unknown>;
const editable=new Set<OperationalCollection>(['lancamentos','separadores','caixas_base','tempos_ociosos']);
function validId(id:unknown):id is string {return typeof id==='string'&&id.length>0&&id.length<=128;}
function rows(snapshot:OperationalSnapshot):Row[]{
 if(!snapshot.rows.every(row=>row!==null&&typeof row==='object'&&!Array.isArray(row)&&validId((row as Row).id)))
  throw Error('FIRESTORE_OPERATIONAL_INVALID_ROWS');
 const items=snapshot.rows as Row[];
 if(new Set(items.map(row=>row.id)).size!==items.length)throw Error('FIRESTORE_OPERATIONAL_DUPLICATE_ID');
 return items;
}
function editableCollection(collection:OperationalCollection){
 if(!editable.has(collection))throw Error('FIRESTORE_OPERATIONAL_MUTATION_NOT_ALLOWED');
}
/** No implicit retries: callers must reload and resolve conflicts before trying again. */
export function createOperationalMutationService(repository:Repo){
 return {
  async insert(collection:OperationalCollection,record:Row,expectedRevision:number){
   editableCollection(collection);
   if(!record||typeof record!=='object'||Array.isArray(record)||!validId(record.id))throw Error('FIRESTORE_OPERATIONAL_INVALID_RECORD');
   const snapshot=await repository.load(collection),current=rows(snapshot);
   if(snapshot.revision!==expectedRevision)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   if(current.some(row=>row.id===record.id))throw Error('FIRESTORE_OPERATIONAL_DUPLICATE_ID');
   return repository.replace(collection,expectedRevision,[...current,structuredClone(record)]);
  },
  async correct(collection:OperationalCollection,id:string,patch:Row,expectedRevision:number){
   editableCollection(collection);
   if(!validId(id)||!patch||typeof patch!=='object'||Array.isArray(patch)||Object.hasOwn(patch,'id'))throw Error('FIRESTORE_OPERATIONAL_INVALID_CORRECTION');
   const snapshot=await repository.load(collection),current=rows(snapshot);
   if(snapshot.revision!==expectedRevision)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   if(!current.some(row=>row.id===id))throw Error('FIRESTORE_OPERATIONAL_NOT_FOUND');
   return repository.replace(collection,expectedRevision,current.map(row=>row.id===id?{...row,...structuredClone(patch)}:row));
  },
  async remove(collection:OperationalCollection,id:string,expectedRevision:number){
   editableCollection(collection);
   if(!validId(id))throw Error('FIRESTORE_OPERATIONAL_INVALID_ID');
   const snapshot=await repository.load(collection),current=rows(snapshot);
   if(snapshot.revision!==expectedRevision)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   if(!current.some(row=>row.id===id))throw Error('FIRESTORE_OPERATIONAL_NOT_FOUND');
   return repository.replace(collection,expectedRevision,current.filter(row=>row.id!==id));
  }
 };
}
