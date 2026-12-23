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
