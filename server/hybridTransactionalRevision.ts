/**
 * A revision update must be committed in the SAME Firestore transaction as
 * every affected collection mutation. Pure protocol helper, not yet wired.
 * This does not certify historical coverage or grant write authority.
 */
export type HybridRevisionMarker={
 version:1;revision:number;coversAllMutations:true;
 writerProtocol:'hybrid-transactional-v1';
};
type Snapshot={exists():boolean;data():unknown};
export type RevisionTransaction={
 get(ref:unknown):Promise<Snapshot>;
 set(ref:unknown,value:HybridRevisionMarker):void;
};
const blocked=(reason:string)=>Object.assign(Error('HYBRID_REVISION_BLOCKED: '+reason),{code:'HYBRID_REVISION_BLOCKED',statusCode:503});
export async function prepareHybridRevisionBump(
 tx:RevisionTransaction,markerRef:unknown,
 guard:{writerFenced:true;mutationStaged:true}
):Promise<HybridRevisionMarker>{
 if(guard?.writerFenced!==true||guard?.mutationStaged!==true)throw blocked('writer_or_mutation_unverified');
 const snapshot=await tx.get(markerRef);
 if(!snapshot.exists())throw blocked('marker_not_initialized');
 const previous=snapshot.data() as HybridRevisionMarker;
 if(previous?.version!==1||previous.coversAllMutations!==true||
  previous.writerProtocol!=='hybrid-transactional-v1'||
  !Number.isSafeInteger(previous.revision)||previous.revision<0||
  previous.revision>=Number.MAX_SAFE_INTEGER)throw blocked('invalid_marker');
 const next:HybridRevisionMarker={...previous,revision:previous.revision+1};
 tx.set(markerRef,next);
 return next;
}
