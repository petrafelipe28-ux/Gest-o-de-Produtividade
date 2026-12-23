import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
const built=await build({entryPoints:['server/hybridRevisionCoverage.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {HYBRID_FIRESTORE_WRITE_PATHS,assertHybridRevisionCoverage}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const expected=[
 ['server/lancamentoConfirmation.ts','commitLancamentoConfirmation'],
 ['server/lancamentoConfirmation.ts','espelharContingenciaFirebase'],
 ['server/firestorePickingJournal.ts','commitFirestorePicking'],
 ['server/db.ts','commitLancamentoEdits'],
 ['server/db.ts','bulkDeleteLancamentos'],
 ['server/firebase.ts','reset-and-recovery-writes'],
 ['server/firestoreBudget.ts','setDoc'],
 ['server/firestoreBudget.ts','deleteDoc'],
 ['server/firestoreBudget.ts','writeBatch'],
 ['server/firestoreBudget.ts','runTransaction']
];
test('migration revision audit must account for shared SDK and business write paths',()=>{
 for(const [path,name] of expected){
  assert.equal(HYBRID_FIRESTORE_WRITE_PATHS[path+':'+name],false,path+':'+name);
  assert.ok(readFileSync(path,'utf8').length>0,path);
 }
 assert.throws(()=>assertHybridRevisionCoverage(),/HYBRID_REVISION_COVERAGE_BLOCKED/);
});
test('no marker can certify audit until all write paths are implemented',()=>{
 const source=readFileSync('server/firebase.ts','utf8');
 assert.match(source,/assertHybridRevisionCoverage\(\)/);
 assert.match(source,/hybrid_audit_revision_/);
});
