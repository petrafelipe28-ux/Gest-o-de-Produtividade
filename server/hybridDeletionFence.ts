/**
 * Durable deletion fence for the hybrid window. Every delete must commit a
 * tombstone in the same Firestore transaction as the live document deletion.
 * The Redis historical record remains immutable and cannot be resurrected.
 * Not wired to production until hybrid writer authority is established.
 */
export type HybridDeletionFence={
 version:1;id:string;boundaryId:string;deletedAt:string;requestId:string;
};
type Snapshot={exists():boolean;data():unknown};
export type DeletionTransaction={
 get(ref:unknown):Promise<Snapshot>;
 set(ref:unknown,value:HybridDeletionFence):void;
 delete(ref:unknown):void;
};
const blocked=(reason:string)=>Object.assign(Error('HYBRID_DELETE_BLOCKED: '+reason),{code:'HYBRID_DELETE_BLOCKED',statusCode:503});
const validId=(x:unknown)=>typeof x==='string'&&x.length>0&&!x.includes('/');
export async function commitHybridDeletion(
 tx:DeletionTransaction,refs:{record:{id:string};tombstone:{id:string}},
 input:{id:string;boundaryId:string;requestId:string;deletedAt:string},
 guard:{activeBoundaryId:string;writerFenced:true}
):Promise<{fence:HybridDeletionFence;replayed:boolean}>{
 if(!validId(input?.id)||!validId(input?.requestId)||!(/^[a-f0-9]{64}$/.test(input?.boundaryId||''))||
 !Number.isFinite(Date.parse(input?.deletedAt||'')))throw blocked('invalid_request');
 if(refs?.record?.id!==input.id||refs?.tombstone?.id!==input.id)throw blocked('reference_mismatch');
 if(guard?.writerFenced!==true||guard?.activeBoundaryId!==input.boundaryId)throw blocked('authority_unverified');
 // Read the tombstone first: a replay must never delete a newer record.
 const previous=await tx.get(refs.tombstone);
 if(previous.exists()){
  const data=previous.data() as HybridDeletionFence;
  if(!data||data.version!==1||data.id!==input.id||data.boundaryId!==input.boundaryId||
   data.requestId!==input.requestId||data.deletedAt!==input.deletedAt)
   throw blocked('conflicting_tombstone');
  return {fence:data,replayed:true};
 }
 const fence:HybridDeletionFence={version:1,...input};
 tx.set(refs.tombstone,fence);
 tx.delete(refs.record);
 return {fence,replayed:false};
}
