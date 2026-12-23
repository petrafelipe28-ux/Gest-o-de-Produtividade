/** Offline integrity gate for a fully enumerated Redis recovery snapshot.
 * This does not grant cutover authority or authenticate a caller.
 * The expected digest must come from an independently pinned boundary.
 */
import {verifyCompleteHybridSnapshotDigest} from './hybridSnapshotDigest';
import type {HybridSnapshot} from './hybridRecoveryCoordinator';
import type {HybridRow} from './hybridReadReconciliation';
export function verifyPinnedRedisRecoverySnapshot(
 snapshot:HybridSnapshot<HybridRow>,
 boundary:{sourceRevision:string;sourceDigest:string},
 evidence:{authenticated:true;complete:true;revisionStable:true}
):HybridSnapshot<HybridRow>{
 verifyCompleteHybridSnapshotDigest(snapshot,{revision:boundary.sourceRevision,digest:boundary.sourceDigest},evidence);
 if(snapshot.digest!==undefined&&snapshot.digest!==boundary.sourceDigest)
  throw Object.assign(Error('HYBRID_DIGEST_BLOCKED: claimed_digest_mismatch'),{code:'HYBRID_DIGEST_BLOCKED',statusCode:503});
 return snapshot;
}

/** Strict offline recovery entry point. The evidence is a caller assertion,
 * not an authentication mechanism; only trusted adapters may supply it.
 * No production routing or writer activation is performed here.
 */
export async function recoverVerifiedHybridSnapshot(
 sources:import('./hybridRecoveryCoordinator').HybridRecoverySources,
 evidence:{authenticated:true;complete:true;revisionStable:true}
){
 const {recoverHybridSnapshot}=await import('./hybridRecoveryCoordinator');
 const boundary=await sources.boundary();
 if(!boundary||boundary.state!=='active')throw Object.assign(
  Error('HYBRID_DIGEST_BLOCKED: boundary_not_active'),{code:'HYBRID_DIGEST_BLOCKED',statusCode:503});
 const redis=await sources.redis();
 verifyPinnedRedisRecoverySnapshot(redis,boundary,evidence);
 return recoverHybridSnapshot({
  boundary:async()=>boundary,
  redis:async()=>redis,
  destinationRevisions:sources.destinationRevisions,
  firestore:sources.firestore,
  tombstones:sources.tombstones
 });
}
