import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('../server/lancamentoConfirmation.ts',import.meta.url),'utf8');
const start=src.indexOf('export async function commitLancamentoConfirmation');
const end=src.indexOf('export async function espelharContingenciaFirebase',start);
const body=src.slice(start,end);
test('new confirmation revision protocol is opt-in and leaves default writer unchanged',()=>{
 assert.match(body,/CD_HYBRID_REVISION_WRITER_ENABLED/);
 assert.match(body,/revisionEnabled\?doc\(db,'config','hybrid_firestore_revision_v1'\):null/);
 assert.match(body,/if\(revisionRef&&revisionSnapshot\)/);
});
test('reads revision marker before transaction writes, bumps only on non-replayed writes',()=>{
 assert.ok(body.indexOf('if (existing) return')<body.indexOf('const revisionEnabled='));
 assert.ok(body.indexOf('transaction.get(revisionRef)')<body.indexOf('transaction.set(receiptRef, receipt)'));
 assert.ok(body.indexOf('prepareHybridRevisionBump(')>body.indexOf('transaction.set(receiptRef, receipt)'));
 assert.match(body,/prepareHybridRevisionBump\(revisionTx,revisionRef/);
});
test('global revision coverage remains blocked for incomplete writer paths',async()=>{
 const coverage=await readFile(new URL('../server/hybridRevisionCoverage.ts',import.meta.url),'utf8');
 assert.match(coverage,/'server\/firestoreBudget.ts:runTransaction':false/);
 assert.match(coverage,/'server\/lancamentoConfirmation.ts:commitLancamentoConfirmation':false/);
});

test('picking revision uses same opt-in marker and no bump on receipt replay',async()=>{
 const picking=await readFile(new URL('../server/firestorePickingJournal.ts',import.meta.url),'utf8');
 const start=picking.indexOf('export async function commitFirestorePicking');
 const end=picking.indexOf('export async function recoverFirestorePicking',start);
 const body=picking.slice(start,end);
 assert.ok(body.indexOf('if(saved.exists())')<body.indexOf('const revisionEnabled='));
 assert.ok(body.indexOf('tx.get(revisionRef)')<body.indexOf('tx.set(reference,receipt)'));
 assert.match(body,/prepareHybridRevisionBump\(revisionTx,revisionRef/);
 assert.match(body,/CD_HYBRID_REVISION_WRITER_ENABLED/);
});

test('both writers fail closed if optional global revision protocol is enabled prematurely',async()=>{
 const picking=await readFile(new URL('../server/firestorePickingJournal.ts',import.meta.url),'utf8');
 for(const source of [src,picking]){
  assert.match(source,/import \{assertHybridRevisionCoverage\} from '\.\/hybridRevisionCoverage'/);
  assert.match(source,/if\(revisionEnabled\)assertHybridRevisionCoverage\(\)/);
 }
});
