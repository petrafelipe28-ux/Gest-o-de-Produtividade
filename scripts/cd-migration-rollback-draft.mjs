// Pure offline proposal, no network or execution. Commit versions must be
// independently collected and bound to the exact create-only plan.
import {stable} from './cd-migration-reconcile.mjs';
export function draftConditionalRollback(plan,proofs){
 if(!plan?.planId||!Array.isArray(plan.batches)||!Array.isArray(proofs))throw Error('rollback_input_invalid');
 const writes=plan.batches.flatMap(b=>b.body.writes.slice(0,-1)),seen=new Map();
 for(const p of proofs){if(!p?.name||seen.has(p.name))throw Error('rollback_proof_duplicate');seen.set(p.name,p);}
 if(seen.size!==writes.length)throw Error('rollback_proof_incomplete');
 const deletions=writes.map(w=>{const p=seen.get(w.update.name);
  if(!p||p.planId!==plan.planId||typeof p.updateTime!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(p.updateTime)||stable(p.fields)!==stable(w.update.fields))throw Error('rollback_document_conflict');
  return {delete:w.update.name,currentDocument:{updateTime:p.updateTime}};
 });
 return {status:'draft_not_authorized',planId:plan.planId,deletions,requiresExclusivePause:true,deltaReconciliationRequired:true,receiptsAndAuthorityExcluded:true};
}
