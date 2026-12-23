/**
 * Recovery coordinator for a hybrid snapshot. Does not enable write authority.
 * Each source adapter MUST return a complete snapshot (or explicitly fail).
 * A durable boundary is mandatory, including on process restart.
 */
import {reconcileHybridRows,type HybridRow,type HybridTombstone} from './hybridReadReconciliation';
import type {HybridBoundary} from './hybridBoundary';

export type HybridSnapshot<T>={rows:readonly T[];complete:boolean;revision:string;digest?:string};
export type HybridRecoverySources={
 boundary():Promise<HybridBoundary|null>;
 redis():Promise<HybridSnapshot<HybridRow>>;
 destinationRevisions():Promise<{firestore:string;tombstones:string}>;
 firestore():Promise<HybridSnapshot<HybridRow>>;
 tombstones():Promise<HybridSnapshot<HybridTombstone>>;
};
const fail=(reason:string)=>Object.assign(Error('HYBRID_RECOVERY_BLOCKED: '+reason),{code:'HYBRID_RECOVERY_BLOCKED',statusCode:503});
export async function recoverHybridSnapshot(sources:HybridRecoverySources){
 // No cached marker or local flag may grant authority on restart.
 const boundary=await sources.boundary();
 if(!boundary||boundary.version!==1||boundary.state!=='active'||
 !/^[a-f0-9]{64}$/.test(boundary.id)||!/^[a-f0-9]{64}$/.test(boundary.sourceDigest)||
 !boundary.sourceRevision||!boundary.activatedAt||
 !Number.isFinite(Date.parse(boundary.activatedAt)))throw fail('boundary_not_active');
 // The source revision must be pinned to the durable boundary; a changed Redis
 // history cannot be silently combined with new Firestore confirmations.
 const redis=await sources.redis();
 if(!redis.complete||redis.revision!==boundary.sourceRevision||redis.digest!==boundary.sourceDigest)throw fail('source_changed_or_incomplete');
 // Separate stable collection scans are not necessarily a coherent pair: a
 // deletion can commit after the launch scan and before the tombstone scan.
 // Both markers must cover every mutation and fence the entire read window.
 if(typeof sources.destinationRevisions!=='function')throw fail('destination_revision_fence_required');
 const before=await sources.destinationRevisions();
 if(!before||typeof before.firestore!=='string'||!before.firestore||typeof before.tombstones!=='string'||!before.tombstones)
  throw fail('destination_revision_fence_required');
 const firestore=await sources.firestore();
 const tombstones=await sources.tombstones();
 if(!firestore.complete||!tombstones.complete||!firestore.revision||!tombstones.revision)
  throw fail('destination_incomplete');
 const after=await sources.destinationRevisions();
 if(!after||before.firestore!==after.firestore||before.tombstones!==after.tombstones||
    firestore.revision!==before.firestore||tombstones.revision!==before.tombstones)
  throw fail('destination_changed_during_recovery');
 const merged=reconcileHybridRows({
  redisHistorical:redis.rows,firestoreRows:firestore.rows,tombstones:tombstones.rows,
  boundaryId:boundary.id,sourceComplete:redis.complete,
  destinationComplete:firestore.complete,tombstonesComplete:tombstones.complete
 });
 return {boundaryId:boundary.id,...merged};
}
