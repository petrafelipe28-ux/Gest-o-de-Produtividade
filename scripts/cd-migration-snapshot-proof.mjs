import {stable,digest} from './cd-migration-reconcile.mjs';

// Commits the actual captured data and the original metadata from this capture.
// This is not proof that the live source was complete or globally frozen.
export function createSnapshotProof(snapshot){
 const base=snapshot?.hashes?.['base:caixas:v2'],overlay=snapshot?.hashes?.['base:caixas:redis_primary:v1'];
 if(!base||!overlay||typeof base!=='object'||typeof overlay!=='object'||!base.__revision||!overlay.__revision||overlay.__source_revision!==base.__revision)throw Error('snapshot_box_revision_unverified');
 const count=v=>{if(typeof v!=='string'||!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v)))throw Error('snapshot_box_count_invalid');return Number(v);};
 const baseCount=count(base.__count),overlayCount=count(overlay.__count),overlayReceipts=count(overlay.__receipts);
 const baseFields=Object.keys(base),overlayFields=Object.keys(overlay);
 if(baseFields.filter(x=>x.startsWith('box:')).length!==baseCount||baseFields.length!==baseCount+2||overlayFields.filter(x=>x.startsWith('box:')).length!==overlayCount||overlayFields.filter(x=>x.startsWith('receipt:')).length!==overlayReceipts||overlayFields.length!==overlayCount+overlayReceipts+4)throw Error('snapshot_box_count_mismatch');
 const journalRevision=snapshot.hashes?.['upstash:lancamentos:contingencia:v1']?.__revision;
 if(typeof journalRevision!=='string'||!journalRevision)throw Error('snapshot_journal_revision_missing');
 const {integrity,...content}=snapshot;
 return {version:1,algorithm:'sha256-stable-json-v1',root:digest(stable(content)),source:{baseRevision:base.__revision,baseCount,overlayRevision:overlay.__revision,overlaySourceRevision:overlay.__source_revision,overlayCount,overlayReceipts,journalRevision}};
}
export function verifySnapshotProof(snapshot){
 if(!snapshot?.integrity||stable(snapshot.integrity)!==stable(createSnapshotProof(snapshot)))throw Error('snapshot_proof_invalid');
 return true;
}
