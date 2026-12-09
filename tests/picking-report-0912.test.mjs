import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
async function load(path){const result=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));}
const {currentPickingRows,borgesBoxes}=await load('src/utils/declaredPicking0912.ts');
const {calculateRanking}=await load('server/ranking.ts');
const {summarizeLaunches}=await load('server/launchSummary.ts');
const {pickingProductionAdjustments}=await load('server/pickingProductionAdjustments.ts');
const data='2026-12-09T03:00:00.000Z';
const seps=currentPickingRows.map((row,i)=>({id:String(i),nome:row.name,ativo:true}));
const options={startDate:data,endDate:'2026-12-10T02:59:59.999Z',onlyActive:true};
function imported(){return currentPickingRows.flatMap((row,i)=>Array.from({length:row.pedidos},(_,n)=>({id:i+':'+n,data,caixa:row.name==='GABRIEL BORGES'&&n<40?borgesBoxes[n]:'C'+i+':'+n,pedido:'P'+i+':'+n,separador_id:String(i),separador_nome:row.name,itens:0,pedidoPendente:true,pickingSemHorario:true,dataCaptacao:'2026-12-07'})));}
test('relatório fornecido: 518 pedidos e 4356 itens; diferença anterior de 1468',()=>{
 assert.equal(currentPickingRows.reduce((n,r)=>n+r.pedidos,0),518);
 assert.equal(currentPickingRows.reduce((n,r)=>n+r.itens,0),4356);
 const previous={ 'CLAUDIA VALERIA':818,GUSTAVO:682,'LUCAS CONDE':543,'BRUNO HENRIQUE':480,'GABRIEL BORGES':0,EDUARDO:221,'DAIANE TEREZA':144,'GABRIEL SOUZA':0 };
 assert.deepEqual(currentPickingRows.map(r=>r.itens-previous[r.name]),[262,177,0,0,435,177,238,179]);
 assert.equal(4356-2888,1468);
});
test('518 importações administrativas contam uma vez; resumo e ranking usam a mesma revisão',()=>{
 const rows=imported(),before=JSON.stringify(rows);
 const ranking=calculateRanking(rows,seps,options),summary=summarizeLaunches(rows,new Date(data));
 assert.deepEqual([ranking.totalPedidos,ranking.totalItens,summary.totalPedidosHoje,summary.totalItensHoje],[518,4356,518,4356]);
 for(const report of currentPickingRows){const item=ranking.items.find(r=>r.separador_nome===report.name);assert.deepEqual([item.total_pedidos,item.total_itens],[report.pedidos,report.itens]);}
 assert.equal(rows.length,518);assert.ok(rows.every(r=>r.itens===0));assert.equal(JSON.stringify(rows),before);
 assert.equal(ranking.items.find(r=>r.separador_nome==='CLAUDIA VALERIA').score,Number((0.5+0.3+0.2*(9/17.9)).toFixed(4)));
});
test('Borges: 10 caixas adicionais identificadas pelo marcador não viram 60 pedidos',()=>{
 const rows=imported(),details=pickingProductionAdjustments(rows).find(r=>r.name==='GABRIEL BORGES');
 assert.equal(details.pedidos,0);assert.equal(details.caixas,0);
 rows.filter(r=>r.separador_nome==='GABRIEL BORGES').forEach(r=>{r.pedidoPendente=false;r.itens=7;});
 const summary=summarizeLaunches(rows,new Date(data));
 assert.deepEqual([summary.totalPedidosHoje,summary.totalItensHoje],[518,4356]);
});
test('conferência individual substitui o saldo, sem somar o relatório novamente',()=>{
 const rows=imported();
 for(const report of currentPickingRows){const group=rows.filter(r=>r.separador_nome===report.name);group.forEach((r,i)=>{r.pedidoPendente=false;r.itens=i===0?report.itens:0;});}
 assert.ok(pickingProductionAdjustments(rows).every(r=>r.itens===0&&r.pedidos===0));
 const summary=summarizeLaunches(rows,new Date(data));
 assert.deepEqual([summary.totalPedidosHoje,summary.totalItensHoje],[518,4356]);
 const first=rows[0];first.itens+=5;
 assert.equal(summarizeLaunches(rows,new Date(data)).totalItensHoje,4361);
});
test('bipagem real fora do controle permanece adicional, inclusive para Borges',()=>{
 const rows=imported();rows.push({...rows[0],id:'REAL',caixa:'REAL',pedido:'REAL',itens:7,pedidoPendente:false,pickingSemHorario:false,separador_nome:'GABRIEL BORGES',separador_id:String(currentPickingRows.findIndex(r=>r.name==='GABRIEL BORGES'))});
 const summary=summarizeLaunches(rows,new Date(data)),ranking=calculateRanking(rows,seps,options);
 assert.deepEqual([summary.totalPedidosHoje,summary.totalItensHoje,ranking.totalPedidos,ranking.totalItens],[519,4363,519,4363]);
 assert.equal(summarizeLaunches(rows,new Date('2026-12-10T03:00:00Z')).totalItensHoje,0);
});
test('materiais de um pedido ainda pendente não divergem entre resumo e ranking',()=>{
 const rows=imported();rows[0].itens=999;
 const summary=summarizeLaunches(rows,new Date(data)),ranking=calculateRanking(rows,seps,options);
 assert.equal(summary.totalItensHoje,4356);assert.equal(ranking.totalItens,4356);
 const other=[{...rows[0],data:'2026-12-10T12:00:00Z'}];
 assert.equal(summarizeLaunches(other,new Date('2026-12-10T12:00:00Z')).totalItensHoje,0);
});
test('outro dia de captação e registros reais não são absorvidos no controle',()=>{
 const rows=imported();rows.push({...rows[0],id:'OUTRO',caixa:'OUTRO',pedido:'OUTRO',dataCaptacao:'2026-12-08',itens:3,pedidoPendente:false});
 assert.equal(summarizeLaunches(rows,new Date(data)).totalItensHoje,4359);
});
