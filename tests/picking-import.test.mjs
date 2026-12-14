import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['src/utils/parsePickingImport.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {parsePickingImport}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('Excel, CSV e Markdown normalizam Conde e não duplicam pedido',()=>{
 const result=parsePickingImport('Caixa\tPedido\tColaborador\n1668187647\t545657847\tCONDE\n| 1668187647 | 545657847 | Lucas Conde | |\n1668187892;545773183;Bruno Henrique');
 assert.equal(result.rows.length,2);assert.equal(result.duplicates,1);assert.equal(result.rows[0].name,'LUCAS CONDE');assert.deepEqual(result.errors,[]);
});
test('conflito de caixa ou de pedido bloqueia a importação',()=>{
 const result=parsePickingImport('1668187647;545657847;CONDE\n1668187647;545657848;BRUNO\n1668187892;545657847;BRUNO');
 assert.equal(result.rows.length,1);assert.equal(result.errors.length,2);
});
test('linhas inválidas e listas acima de 2.000 são rejeitadas',()=>{
 assert.equal(parsePickingImport('123;456;CONDE').errors.length,1);
 const rows=Array.from({length:2001},(_,i)=>String(1668000000+i)+';'+String(545600000+i)+';CONDE').join('\n');
 assert.ok(parsePickingImport(rows).errors.some(e=>e.includes('2.000')));
});

const reconCode=(await build({entryPoints:['server/pickingBaseReconciliation.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {pickingAllowedWithHistoryGap}=await import('data:text/javascript;base64,'+Buffer.from(reconCode).toString('base64'));
test('December picking remains eligible with November missing only when Redis capture is verified',()=>{
 const gaps=['2026-11'];assert.equal(pickingAllowedWithHistoryGap(gaps,'2026-12-11','2026-12-11T12:00:00Z'),true);
 assert.equal(pickingAllowedWithHistoryGap(gaps,'2026-12-11','2026-11-30'),false);
 assert.equal(pickingAllowedWithHistoryGap(gaps,'2026-11-30','2026-11-30'),false);
 assert.equal(pickingAllowedWithHistoryGap(gaps,'2026-12-11',undefined),false);
 assert.equal(pickingAllowedWithHistoryGap(gaps,'2026-12-11','2026-12-12'),false);
 assert.equal(pickingAllowedWithHistoryGap(['2026-11','2026-12'],'2026-12-11','2026-12-11'),false);
 assert.equal(pickingAllowedWithHistoryGap(gaps,'2026-12-11','2026-12-00'),false);
 assert.equal(pickingAllowedWithHistoryGap([],'2026-12-11',undefined),true);
});

test('all ambiguous variants including first occurrence are quarantined; unrelated boxes remain eligible',()=>{const r=parsePickingImport('1668187647;545657847;CONDE\n1668187647;545657848;BRUNO\n1668187892;545657848;BRUNO\n1668187893;545657849;BRUNO\n1668187647;545657847;LUCAS CONDE','2026-12-14','2026-12-14');assert.deepEqual(r.eligibleRows.map(x=>x.caixa),['1668187893']);assert.equal(r.conflicts.length,3);assert.deepEqual(r.conflicts[0].lines,[1,5]);assert.equal(r.duplicates,1);assert.deepEqual(r.blockingErrors,[]);});
test('different explicitly supplied capture data is not silently ignored',()=>{const r=parsePickingImport('1668187647;545657847;CONDE\n1668187647;545657847;CONDE;14/12/2026','2026-12-14','2026-12-14');assert.equal(r.eligibleRows.length,0);assert.equal(r.conflicts.length,2);assert.equal(r.duplicates,0);assert.equal(parsePickingImport('123;456;CONDE').blockingErrors.length,1);});
