import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';

// Exercita a classe real sem credenciais nem gravações em serviços externos.
const tempDir = new URL('./.report-test-build/', import.meta.url);
await mkdir(tempDir, { recursive: true });
after(() => rm(tempDir, { recursive: true, force: true }));
globalThis.__caixasMocks = {};
const result = await build({
  entryPoints: ['server/db.ts'], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false,
  plugins: [{ name: 'cloud-mocks', setup(b) {
    b.onLoad({ filter: /server\/(firebase|redis)\.ts$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const names = [...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m => m[1]);
      const constants = [...source.matchAll(/export\s+const\s+(\w+)/g)].map(m => m[1]);
      return { contents: [
        ...names.map(n => `export function ${n}(...args) { return globalThis.__caixasMocks.${n}?.(...args); }`),
        ...constants.map(n => `export const ${n} = null;`)
      ].join('\n'), loader: 'js' };
    });
  }}]
});
const compiled = new URL('db.mjs', tempDir);
await (await import('node:fs/promises')).writeFile(compiled, result.outputFiles[0].text);
const { db: instance } = await import(pathToFileURL(compiled.pathname).href);
const box = (code, pedido = code) => ({ id: `cx_${code}`, caixa: code, pedido, itens: 7, data_captacao: '2026-10-22', updatedAt: '2026-10-23T00:00:00Z' });
const fresh = () => {
  process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE = 'false';
  globalThis.__caixasMocks = {};
  const db = new instance.constructor();
  db.scheduleExcelWorkbookUpdate = () => {};
  db.ensureCaixasAtualizadas = async () => {};
  return db;
};


const makeReport = (cut = '', deletedAt = '') => {
 const db=fresh(); db.persist=()=>{};
 const d=db.getFullDatabase();
 d.separadores=[{id:'s1',nome:'Teste',ativo:true}];
 d.tempos_operacao=[]; d.reinicios_produtividade=[];
 d.corte_metricas_data=cut;
 d.exclusoes_metricas_antigas=deletedAt ? [{dataCorte:cut,dataOperacao:deletedAt}] : [];
 d.lancamentos=Array.from({length:13},(_,i)=>({id:`l${i}`,separador_id:'s1',separador_nome:'Teste',caixa:`c${i}`,pedido:`p${i}`,itens:i<6?29:13,data:i<6?'2026-11-06T13:35:30.000Z':'2026-11-06T14:08:45.000Z',loteConfirmacaoId:i<6?'a':'b',loteConfirmadoEm:i<6?'2026-11-06T13:35:30.000Z':'2026-11-06T14:08:45.000Z'}));
 return db;
};
const report=db=>db.getRelatorioHistoricoBipes({dataInicio:'2026-11-06',dataFim:'2026-11-06'}).separadores[0];
test('confirmed lots count once per lot even without tempos_operacao cache',()=>{
 const db=makeReport();const r=report(db);
 assert.equal(r.totalLotes,2);assert.equal(r.totalCaixas,13);assert.equal(r.intervalos.length,1);
 assert.equal(r.intervalos[0].tempoEntreBipesMinutos,33.25);
 assert.equal(db.getMetricasProdutividadeOperadores('2026-11-06')[0].totalLotesHoje,2);
});
test('metric cutoff does not erase confirmed production or restore old intervals',()=>{
 const db=makeReport('2026-11-07','2026-11-06T15:00:00Z');const r=report(db);
 assert.equal(r.totalLotes,2);assert.equal(r.lotesConfirmados.length,2);assert.equal(r.intervalos.length,0);
});
test('new confirmations after deletion produce intervals even with future cutoff',()=>{
 const db=makeReport('2026-11-07','2026-11-06T12:00:00Z');const r=report(db);
 assert.equal(r.totalLotes,2);assert.equal(r.intervalos.length,1);
});
test('missing deletion audit conservatively preserves removed intervals',()=>{
 const r=report(makeReport('2026-11-07'));assert.equal(r.totalLotes,2);assert.equal(r.intervalos.length,0);
});
test('a productivity reset still excludes earlier confirmations',()=>{
 const db=makeReport();db.getFullDatabase().reinicios_produtividade=[{tipoEscopo:'todos',dataInicio:'2026-11-06',dataFim:'2026-11-06',timestampReinicioMs:Date.parse('2026-11-06T14:00:00Z')}];
 const r=report(db);assert.equal(r.totalLotes,1);assert.equal(r.lotesConfirmados.length,1);assert.equal(r.totalIntervalosValidos,0);
});
test('long intervals outside lunch remain in the descriptive average',()=>{
 const db=makeReport();
 for(const l of db.getFullDatabase().lancamentos){
   l.data=l.loteConfirmadoEm=l.loteConfirmacaoId==='a'?'2026-11-06T11:00:00Z':'2026-11-06T12:30:00Z';
 }
 const r=report(db);
 assert.equal(r.totalIntervalosValidos,1);
 assert.equal(r.mediaIntervaloMinutos,90);
 assert.equal(r.intervalos[0].pausasDescontadasMs,0);
 assert.equal(db.getMetricasProdutividadeOperadores('2026-11-06')[0].mediaIntervaloMinutos,90);
});

test('lunch deducts 67 minutes when the interval spans the normal return',()=>{
 const db=makeReport();
 for(const l of db.getFullDatabase().lancamentos) l.data=l.loteConfirmadoEm=l.loteConfirmacaoId==='a'?'2026-11-06T15:50:00Z':'2026-11-06T17:10:00Z';
 const r=report(db);
 assert.equal(r.intervalos[0].tempoEntreBipesMs,80*60000);
 assert.equal(r.intervalos[0].pausasDescontadasMs,67*60000);
 assert.equal(r.mediaIntervaloMinutos,13);
});
test('a lunch beep resumes work early without deducting the remainder again',()=>{
 const db=makeReport();
 for(const l of db.getFullDatabase().lancamentos) l.data=l.loteConfirmadoEm=l.loteConfirmacaoId==='a'?'2026-11-06T15:50:00Z':'2026-11-06T16:40:00Z';
 db.getFullDatabase().lancamentos.push({id:'next',separador_id:'s1',caixa:'next',pedido:'next',itens:1,data:'2026-11-06T17:10:00Z',loteConfirmacaoId:'c',loteConfirmadoEm:'2026-11-06T17:10:00Z'});
 const r=report(db);
 assert.equal(r.totalIntervalosValidos,2);
 assert.equal(r.intervalos.reduce((s,i)=>s+i.pausasDescontadasMs,0),40*60000);
 assert.equal(r.mediaIntervaloMinutos,20);
});

test('completed work crossing 16:40 is not automatically deducted',()=>{
 const db=makeReport();
 for(const l of db.getFullDatabase().lancamentos) l.data=l.loteConfirmadoEm=l.loteConfirmacaoId==='a'?'2026-11-06T19:30:00Z':'2026-11-06T20:10:00Z';
 const r=report(db);
 assert.equal(r.mediaIntervaloMinutos,40);
 assert.equal(r.intervalos[0].pausasDescontadasMs,0);
});
test('daily and history use identical supervised pauses without mutating records',()=>{
 const db=makeReport();const d=db.getFullDatabase();
 d.tempos_ociosos=[{id:'pause',separador_id:'s1',data:'2026-11-06',hora_inicio:'10:40:00',hora_fim:'10:50:00'}];
 const before=JSON.stringify(d);
 const r=report(db);const m=db.getMetricasProdutividadeOperadores('2026-11-06')[0];
 assert.equal(r.mediaIntervaloMinutos,23.25);
 assert.equal(m.mediaIntervaloMinutos,r.mediaIntervaloMinutos);
 assert.equal(m.intervalosConsiderados,r.totalIntervalosValidos);
 assert.equal(JSON.stringify(d),before);
});
test('deleting one interval preserves production and does not bridge the gap',()=>{
 const db=makeReport();const r=report(db);
 db.intervalosExcluidos.add(JSON.stringify(['s1',r.intervalos[0].id]));
 const m=db.getMetricasProdutividadeOperadores('2026-11-06')[0];
 assert.equal(m.totalLotesHoje,2);assert.equal(m.totalCaixasHoje,13);
 assert.equal(m.intervalosConsiderados,0);assert.equal(m.mediaIntervaloMinutos,0);
});

function mockLotDeletion(db, fail = false) {
 globalThis.__caixasMocks.marcarMutacaoLancamentos=async()=> 'delete-token';
 globalThis.__caixasMocks.publicarMutacaoLancamentos=async()=>{};
 globalThis.__caixasMocks.excluirLancamentosConfirmados=async(ids,lotes)=>{
  if(fail) throw Error('Firestore unavailable');
  return db.getFullDatabase().tempos_operacao.filter(t=>lotes.some(l=>l.operadorId===t.operadorId&&l.loteId===t.loteId)).map(t=>({...t,loteExcluido:true}));
 };
}
test('partial deletion recalculates lot items without deleting the confirmation',async()=>{
 const db=makeReport();mockLotDeletion(db);
 await db.deleteLancamento('l0');
 const r=report(db);
 assert.equal(r.totalLotes,2);assert.equal(r.totalCaixas,12);
 const lote=r.lotesConfirmados.find(l=>l.id==='a');
 assert.equal(lote.quantidadePicklists,5);assert.equal(lote.totalItens,145);
});
test('last-box deletion hides the confirmation and never bridges its interval',async()=>{
 const db=makeReport();const d=db.getFullDatabase();
 d.tempos_operacao=[{id:'tb',operadorId:'s1',loteId:'b',timestampConfirmacao:'2026-11-06T14:08:45Z'}];
 d.lancamentos.push({id:'lc',separador_id:'s1',caixa:'cc',pedido:'pc',itens:1,data:'2026-11-06T15:00:00Z',loteConfirmacaoId:'c',loteConfirmadoEm:'2026-11-06T15:00:00Z'});
 mockLotDeletion(db);
 await db.bulkDeleteLancamentos(d.lancamentos.filter(l=>l.loteConfirmacaoId==='b').map(l=>l.id));
 const r=report(db);
 assert.equal(r.totalLotes,2);assert.equal(r.totalCaixas,7);
 assert.equal(r.lotesConfirmados.some(l=>l.id==='b'),false);
 assert.equal(r.intervalos.length,0);
 assert.equal(db.getMetricasProdutividadeOperadores('2026-11-06')[0].totalLotesHoje,2);
 assert.equal(d.tempos_operacao[0].loteExcluido,true);
});
test('failed deletion leaves memory unchanged and blocks unsafe follow-up',async()=>{
 const db=makeReport();const before=JSON.stringify(db.getFullDatabase());mockLotDeletion(db,true);
 await assert.rejects(db.deleteLancamento('l0'),/Firestore/);
 assert.equal(JSON.stringify(db.getFullDatabase()),before);
 await assert.rejects(db.deleteLancamento('l1'),/indisponível/);
});
test('already deleted identified confirmation cannot survive through old operation records',()=>{
 const db=makeReport();const d=db.getFullDatabase();const id='deleted-confirmation-123';
 d.tempos_operacao=[{id:`top_${id}_0`,loteId:id,operadorId:'s1',timestampConfirmacao:'2026-11-06T13:50:00Z'}];
 const r=report(db);assert.equal(r.totalLotes,2);assert.equal(r.intervalos.length,0);
});
