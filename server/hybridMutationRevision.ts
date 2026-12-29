import {doc} from './firestoreBudget';
import {firebasePrimaryTarget} from './migrationAuthority';
import {assertHybridRevisionCoverage} from './hybridRevisionCoverage';
import {prepareHybridRevisionBump} from './hybridTransactionalRevision';

/** Read before business writes; global coverage must remain independently proven. */
export async function readHybridMutationRevision(tx:any,db:any){
 if(process.env.CD_HYBRID_REVISION_WRITER_ENABLED!=='true')return null;
 assertHybridRevisionCoverage();
 if(!firebasePrimaryTarget())throw Object.assign(Error('HYBRID_REVISION_WRITER_UNFENCED'),{code:'HYBRID_REVISION_WRITER_UNFENCED',statusCode:503});
 const ref=doc(db,'config','hybrid_firestore_revision_v1');
 return {ref,snapshot:await tx.get(ref)};
}

/** Stage the marker in the same transaction as the mutation. */
export async function applyHybridMutationRevision(tx:any,state:Awaited<ReturnType<typeof readHybridMutationRevision>>){
 if(!state)return;
 const adapter={get:async()=>state.snapshot,set:(ref:unknown,value:any)=>tx.set(ref,value)};
 await prepareHybridRevisionBump(adapter,state.ref,{writerFenced:true,mutationStaged:true});
}
