import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const db=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const repo=readFileSync(new URL('../server/firestoreOperationalRepository.ts',import.meta.url),'utf8');
test('reset has a dedicated serialized Firestore-only route rather than legacy Redis writer',()=>{
 const start=db.indexOf('public reiniciarMetricasProdutividade(');
 const end=db.indexOf('private async performReiniciarMetricasProdutividade(',start);
 const body=db.slice(start,end);
 assert.match(body,/firestoreOnlyRequested\(\)/);
 assert.match(body,/freshResetWriteTail\.then/);
 assert.match(body,/return this\.runLancamentosWrite/);
});
test('reset commits all three operational snapshots before publishing RAM',()=>{
 const start=db.indexOf('private async performReiniciarMetricasProdutividade(');
 const end=db.indexOf('public async excluirIntervalosProdutividade(',start);
 const body=db.slice(start,end);
 assert.match(body,/prepareResetAndCommit\(/);
 assert.match(body,/expectedRevisions:\{tempos_operacao:/);
 assert.match(body,/estados_atividade:revisions\[2\]/);
 assert.ok(body.indexOf('prepareResetAndCommit(')<body.indexOf('this.data.tempos_operacao=committed'));
 assert.ok(body.indexOf('return reinicioRecord;')<body.indexOf('await excluirTemposOperacaoFirestore('));
});
test('reset repository writes state transitions in same CAS batch',()=>{
 assert.match(repo,/\{collection:'estados_atividade',expectedRevision:input.expectedRevisions.estados_atividade,rows:nextStates\}/);
});
