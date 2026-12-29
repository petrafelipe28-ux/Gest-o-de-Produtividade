/**
 * A migration audit must never mistake a revision marker for complete
 * historical coverage. Until all write paths are instrumented, the marker
 * cannot be used to certify Firestore history.
 */
export const HYBRID_FIRESTORE_WRITE_PATHS={
 'server/lancamentoConfirmation.ts:commitLancamentoConfirmation':false,
 'server/lancamentoConfirmation.ts:espelharContingenciaFirebase':false,
 'server/firestorePickingJournal.ts:commitFirestorePicking':false,
 'server/db.ts:commitLancamentoEdits':false,
 'server/db.ts:bulkDeleteLancamentos':false,
 'server/firebase.ts:reset-and-recovery-writes':false,
 'server/firestoreBudget.ts:setDoc':false,
 'server/firestoreBudget.ts:deleteDoc':false,
 'server/firestoreBudget.ts:writeBatch':false,
 'server/firestoreBudget.ts:runTransaction':false,
} as const;
export function assertHybridRevisionCoverage(paths:Record<string,boolean>=HYBRID_FIRESTORE_WRITE_PATHS){
 const missing=Object.entries(paths).filter(([,covered])=>covered!==true).map(([name])=>name);
 if(!Object.keys(paths).length||missing.length)
  throw Object.assign(Error('HYBRID_REVISION_COVERAGE_BLOCKED: '+(missing.length?missing.join(','):'no_write_paths')),{code:'HYBRID_REVISION_COVERAGE_BLOCKED',statusCode:503});
}
