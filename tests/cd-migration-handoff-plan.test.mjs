import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileHandoff} from '../scripts/cd-migration-handoff-plan.mjs';
import {migrationFixture,setFixtureReceipts} from '../scripts/cd-migration-self-test.mjs';
import {recoverBoxesSnapshot,recoverLaunchSnapshot} from '../server/launchSnapshotRecovery.ts';
import {plan} from '../scripts/cd-migration-batch-plan.mjs';
import {encode,decode} from '../scripts/cd-migration-finalize.mjs';
const box={id:'box1',caixa:'1600000000',pedido:'530000000',itens:10};
const metadata={baseRevision:'1:base',baseCount:1,overlayRevision:'overlay',overlayCount:0,overlayReceipts:0,frozenAt:'2026-12-14T12:00:00Z'};
test('full plan recovers all boxes and confirmed/provisional launches, preserving exact hashes',async()=>{
 const {snapshot,rows}=migrationFixture();const pending={...rows[0],id:'pending',caixa:'1699999999',pedido:'',itens:0,pedidoPendente:true};setFixtureReceipts(snapshot,[{rows:[pending]}]);
 const p=compileHandoff(snapshot,[box],[],metadata);
 assert.equal(p.summary.canonicalLaunches,2);assert.equal(p.summary.canonicalBoxes,1);
 assert.deepEqual(await recoverLaunchSnapshot(p.launchSnapshot.manifest,async i=>p.launchSnapshot.parts[i]),[rows[0],pending]);
 assert.deepEqual(await recoverBoxesSnapshot(p.boxSnapshot.manifest,async i=>p.boxSnapshot.parts[i]),[box]);
 assert.equal(p.records.find(r=>r.collection==='supervisores').data.passwordHash,'preserve-synthetic-hash');
 assert.equal(p.records.find(r=>r.collection==='supervisores').data.passwordSalt,'preserve-synthetic-salt');
 assert.equal(plan(p.records).documents,p.records.length);
});
test('unique pending boxes promoted once; existing official boxes retain authoritative item count and absent date',()=>{
 const {snapshot}=migrationFixture();snapshot.strings['caixas:importacao:pendentes:20261203']=JSON.stringify([{...box,itens:15},{caixa:'2',pedido:'3',itens:4}]);
 const p=compileHandoff(snapshot,[box],[],metadata);assert.equal(p.summary.pendingPromoted,1);const recovered=JSON.parse(p.boxSnapshot.parts[0].payload);
 assert.equal(recovered.find(r=>r.caixa===box.caixa).itens,10);assert(recovered.every(r=>!('data_captacao'in r)));
 assert.equal(p.records.find(r=>r.id==='migration_pending_caixas').data.payload,snapshot.strings['caixas:importacao:pendentes:20261203']);
});
test('six-style missing-item envelope remains quarantined, never fabricated as deletion or reinserted',()=>{
 const {snapshot}=migrationFixture();const raw=JSON.stringify({code:'9',at:'2026-10-28T10:00:00Z'});snapshot.hashes['upstash:caixas_base:confirmed_changes:v1']={entries:[['9',raw]],pre:[null,null],post:[null,null],countBefore:1,countAfter:1};
 const p=compileHandoff(snapshot,[box],[],metadata);assert.equal(p.summary.ambiguousBoxesQuarantined,1);assert.equal(p.summary.canonicalBoxes,1);assert.deepEqual(p.records.find(r=>r.id==='migration_unresolved_box_envelopes').data.records,[{code:'9',record:JSON.parse(raw)}]);
});
test('activity closures, excluded intervals and latest real interval cursor survive migration',()=>{
 const {snapshot}=migrationFixture();const state={operadorId:'sep',status:'encerrado',updatedAt:'2026-12-14T12:00:00Z'};snapshot.strings['operador:estado_atividade:sep']=JSON.stringify(state);
 const t={id:'t1',operadorId:'sep',loteId:'l1',timestampConfirmacao:'2026-12-14T11:00:00Z'};snapshot.strings['upstash:tempos_operacao']=JSON.stringify([t]);const exclusion={operadorId:'sep',intervaloId:'t1',administradorId:'admin',excluidoEm:'2026-12-14T12:00:00Z'};
 snapshot.hashes['cd:produtividade:intervalos-excluidos:v1']={entries:[['x',JSON.stringify(exclusion)]],pre:[null,null],post:[null,null],countBefore:1,countAfter:1};const p=compileHandoff(snapshot,[box],[],metadata);
 assert.deepEqual(p.records.find(r=>r.id==='estados_atividade_operadores').data.estados.sep,state);assert.deepEqual(p.records.find(r=>r.id==='intervalos_excluidos').data.registros,[exclusion]);assert.deepEqual(p.records.find(r=>r.id.startsWith('ultimo_lote_')).data.tempo,t);
});
test('receipt intervals physically removed by an earlier reset are archived and never resurrected',()=>{
 const {snapshot,rows}=migrationFixture(),t={id:'t1',operadorId:'sep',loteId:'l1',timestampConfirmacao:'2026-12-14T11:00:00Z'};setFixtureReceipts(snapshot,[{rows:[],tempos:[t]}]);snapshot.strings['upstash:reinicios_produtividade']=JSON.stringify([{id:'reset',tipoEscopo:'todos',dataInicio:'2026-12-14',dataFim:'2026-12-14',timestampReinicioMs:Date.parse('2026-12-14T12:00:00Z')}]);
 const p=compileHandoff(snapshot,[box],[],metadata);assert.equal(p.summary.resetTimesNotResurrected,1);assert.equal(p.records.some(r=>r.collection==='tempos_operacao'),false);assert.deepEqual(p.records.find(r=>r.id==='migration_removed_time_t1').data.row,t);assert.equal(p.records.find(r=>r.id==='confirmacao_lancamento_synthetic_receipt_0').data.tempos.length,1);
});
test('a source count mismatch or malformed activity blocks the complete plan',()=>{const {snapshot}=migrationFixture();assert.throws(()=>compileHandoff(snapshot,[box],[],{...metadata,baseCount:2}),/source_count/);snapshot.strings['operador:estado_atividade:sep']='{"operadorId":"other","status":"ativo"}';assert.throws(()=>compileHandoff(snapshot,[box],[],metadata),/invalid_activity/);});
test('empty box snapshot requires an explicit scope and remains integrity checked',async()=>{
 const {snapshot}=migrationFixture(),empty={...metadata,baseCount:0};
 assert.throws(()=>compileHandoff(snapshot,[],[],empty),/empty_box_scope_not_authorized/);
 const p=compileHandoff(snapshot,[],[],{...empty,boxesScope:'empty-authorized'});
 assert.equal(p.certificateFields.boxesScope,'empty-authorized');assert.equal(p.certificateFields.boxCount,0);
 assert.deepEqual(await recoverBoxesSnapshot(p.boxSnapshot.manifest,async i=>p.boxSnapshot.parts[i]),[]);
 await assert.rejects(recoverBoxesSnapshot(p.boxSnapshot.manifest,async()=>null));
 assert.throws(()=>compileHandoff(snapshot,[box],[],{...metadata,boxesScope:'empty-authorized'}),/empty_box_scope_mismatch/);
});
test('explicit empty selection preserves real source counts and refuses pending boxes',()=>{
 const {snapshot}=migrationFixture(),selection={...metadata,baseCount:12,overlayCount:3,boxesScope:'empty-authorized',omitHistoricalBoxes:true};
 assert.throws(()=>compileHandoff(snapshot,[],[],selection),/pending_box_source_unverified/);
 snapshot.strings['caixas:importacao:pendentes:20261203']='[]';
 const p=compileHandoff(snapshot,[],[],selection);
 assert.equal(p.source.baseCount,12);assert.equal(p.source.overlayCount,3);assert.equal(p.certificateFields.boxCount,0);
 snapshot.strings['caixas:importacao:pendentes:20261203']=JSON.stringify([box]);
 assert.throws(()=>compileHandoff(snapshot,[],[],selection),/empty_box_scope_conflicts_with_source_or_pending/);
});
test('Firestore encoder preserves arrays, booleans, hashes and nested complete receipt without logging contents',()=>{const value={array:[1,'a',true,null,{x:0}],hash:'unchanged',receipt:{rows:[box]}};assert.deepEqual(decode(encode(value)),value);});
