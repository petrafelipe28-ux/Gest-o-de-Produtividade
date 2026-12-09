import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['server/launchSummary.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {summarizeLaunches}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('contador usa total completo e dia de São Paulo',()=>{
 const rows=Array.from({length:401},()=>({data:'2026-11-06T12:00:00Z'}));
 rows.push({data:'2026-11-07T02:59:59Z'},{data:'2026-11-07T03:00:00Z'},{data:'inválida'});
 assert.equal(summarizeLaunches(rows,new Date('2026-11-06T23:00:00Z')).totalHoje,402);
});
test('totais diários somam itens e deduplicam pedidos entre colaboradores',()=>{
 const rows=[{data:'2026-11-11T12:00:00Z',itens:10,pedido:' P1 '},{data:'2026-11-11T13:00:00Z',itens:5,pedido:'p1'},{data:'2026-11-11T14:00:00Z',itens:0,pedido:'P2'},{data:'2026-11-10T14:00:00Z',itens:99,pedido:'P3'}];
 const result=summarizeLaunches(rows,new Date('2026-11-11T18:00:00Z'));
 assert.equal(result.totalItensHoje,15);assert.equal(result.totalPedidosHoje,2);
 assert.equal(summarizeLaunches(rows.slice(1),new Date('2026-11-11T18:00:00Z')).totalItensHoje,5);
});
test('meia-noite muda os totais sem apagar histórico',()=>{
 const rows=[{data:'2026-11-12T02:59:59Z',itens:7,pedido:'P1'},{data:'2026-11-12T03:00:00Z',itens:3,pedido:'P2'}];
 assert.equal(summarizeLaunches(rows,new Date('2026-11-12T02:59:59Z')).totalItensHoje,7);
 const next=summarizeLaunches(rows,new Date('2026-11-12T03:00:00Z'));
 assert.equal(next.totalItensHoje,3);assert.equal(next.total,2);assert.equal(next.data,'2026-11-12');
 assert.equal(summarizeLaunches(rows,new Date('2026-11-13T03:00:00Z')).totalItensHoje,0);
});

test('caixas provisórias contam pedidos distintos sem materiais fictícios',()=>{
 const rows=[{data:'2026-12-04T15:00:00Z',itens:0,pedido:'',caixa:'1667001639',pedidoPendente:true},{data:'2026-12-04T15:00:00Z',itens:0,pedido:'',caixa:'1667001485',pedidoPendente:true},{data:'2026-12-04T15:00:00Z',itens:5,pedido:'545123456'}];
 const result=summarizeLaunches(rows,new Date('2026-12-04T16:00:00Z'));
 assert.equal(result.totalPedidosHoje,3);assert.equal(result.totalItensHoje,5);
});


test('produção declarada de 07/12 não cria pedidos nem duplica materiais do diário',()=>{
 const now=new Date('2026-12-07T13:31:00Z');
 const report=summarizeLaunches([],now);
 assert.equal(report.totalPedidosHoje,0);
 assert.equal(report.totalItensHoje,0);
 assert.equal(report.producaoInformada.totalPedidos,543);
 assert.equal(report.producaoInformada.totalItens,4408);
 assert.equal(report.producaoInformada.colaboradores.length,9);
 const actual=summarizeLaunches([{data:now.toISOString(),pedido:'545123456',itens:10}],now);
 assert.equal(actual.totalPedidosHoje,1);assert.equal(actual.totalItensHoje,10);
 assert.equal(actual.producaoInformada.totalPedidos,543);
 assert.equal(summarizeLaunches([],new Date('2026-12-08T03:00:00Z')).producaoInformada,undefined);
});

test('controle atualizado de 09/12 aparece nos totais sem criar lançamentos',()=>{
 const now=new Date('2026-12-09T14:00:00Z');
 const result=summarizeLaunches([],now);
 assert.equal(result.totalPedidosHoje,518);
 assert.equal(result.totalItensHoje,4356);
 assert.equal(result.totalHoje,0);
 assert.equal(result.total,0);
 const tomorrow=summarizeLaunches([],new Date('2026-12-10T03:00:00Z'));
 assert.equal(tomorrow.totalPedidosHoje,0);assert.equal(tomorrow.totalItensHoje,0);
});
test('importação e complemento do mesmo picking não duplicam totais; bipes externos permanecem',()=>{
 const now=new Date('2026-12-09T14:00:00Z');
 const data='2026-12-09T03:00:00Z';
 const admin={data,pickingSemHorario:true,dataCaptacao:'2026-12-07',separador_nome:'CLAUDIA VALERIA'};
 const rows=[{...admin,caixa:'C1',pedido:'P1',itens:10},
   {...admin,caixa:'C2',pedido:'',itens:0,pedidoPendente:true},
   {data,caixa:'1669092518',pedido:'',itens:0,pedidoPendente:true,separador_nome:'GABRIEL BORGES'}];
 let result=summarizeLaunches(rows,now);
 assert.equal(result.totalPedidosHoje,518);assert.equal(result.totalItensHoje,4356);
 rows[2]={...rows[2],pedido:'545950928',itens:7,pedidoPendente:false};
 result=summarizeLaunches(rows,now);
 assert.equal(result.totalPedidosHoje,518);assert.equal(result.totalItensHoje,4356);
 rows.push({data:now.toISOString(),pedido:'P3',itens:5,separador_nome:'CLAUDIA VALERIA'},
   {...admin,dataCaptacao:'2026-12-08',pedido:'P4',itens:3});
 result=summarizeLaunches(rows,now);
 assert.equal(result.totalPedidosHoje,520);assert.equal(result.totalItensHoje,4364);
});
test('produção acima do declarado não é reduzida',()=>{
 const data='2026-12-09T03:00:00Z';
 const rows=Array.from({length:40},(_,i)=>({data,pickingSemHorario:true,separador_nome:'DAIANE TEREZA',pedido:'D'+i,itens:10}));
 const result=summarizeLaunches(rows,new Date('2026-12-09T15:00:00Z'));
 assert.equal(result.totalPedidosHoje,519);assert.equal(result.totalItensHoje,4374);
});

const rankCode=(await build({entryPoints:['server/ranking.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {calculateRanking}=await import('data:text/javascript;base64,'+Buffer.from(rankCode).toString('base64'));
const dayStart='2026-12-09T03:00:00.000Z',dayEnd='2026-12-10T02:59:59.999Z';
const options={startDate:dayStart,endDate:dayEnd,onlyActive:true,periodoName:'Hoje'};
const expected=[['CLAUDIA VALERIA',120,1080,119],['GUSTAVO',90,859,90],['LUCAS CONDE',79,543,79],['BRUNO HENRIQUE',80,480,80],['EDUARDO',50,398,50],['DAIANE TEREZA',39,382,39],['GABRIEL BORGES',50,435,50],['GABRIEL SOUZA',10,179,10]];
const seps=expected.map(([nome],i)=>({id:String(i),nome,ativo:true}));
const borgesCode=(await build({entryPoints:['src/utils/declaredPicking0912.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {borgesBoxes}=await import('data:text/javascript;base64,'+Buffer.from(borgesCode).toString('base64'));
const provisional=()=>borgesBoxes.map((caixa,i)=>({id:'B'+i,data:dayStart,separador_id:'6',separador_nome:'GABRIEL BORGES',caixa,pedido:'',itens:0,pedidoPendente:true}));
test('saldo atualizado complementa 40 provisórios sem criar lançamentos',()=>{
 const rows=provisional(),daily=summarizeLaunches(rows,new Date(dayStart)),ranking=calculateRanking(rows,seps,options);
 assert.equal(daily.totalHoje,40);assert.equal(daily.totalProducaoHoje,518);
 assert.equal(ranking.totalPedidos,daily.totalPedidosHoje);assert.equal(ranking.totalItens,daily.totalItensHoje);
 assert.equal(ranking.totalPedidos,518);assert.equal(ranking.totalItens,4356);
 assert.equal(ranking.totalSeparadores,8);assert.equal(ranking.totalCaixas,517);
 for(const [name,pedidos,itens,caixas] of expected){
   const row=ranking.items.find(r=>r.separador_nome===name);
   assert.deepEqual([row.total_pedidos,row.total_itens,row.total_caixas],[pedidos,itens,caixas]);
   assert.equal(row.lancamentos_ids.length,name==='GABRIEL BORGES'?40:0);
 }
 assert.equal(ranking.items[0].separador_nome,'CLAUDIA VALERIA');
 assert.equal(ranking.items[0].score,Number((0.5+0.3+0.2*((1080/120)/(179/10))).toFixed(4)));
});
test('ranking e resumo acompanham conferencia e novas producoes sem duplicar',()=>{
 const rows=provisional();
 rows[0]={...rows[0],pedido:'545950928',itens:7,pedidoPendente:false};
 rows.push({id:'A',data:dayStart,caixa:'C1',pedido:'P1',itens:10,separador_id:'0',separador_nome:'CLAUDIA VALERIA',pickingSemHorario:true,dataCaptacao:'2026-12-07'});
 rows.push({id:'N',data:'2026-12-09T14:00:00Z',caixa:'C2',pedido:'P2',itens:5,separador_id:'0',separador_nome:'CLAUDIA VALERIA'});
 const daily=summarizeLaunches(rows,new Date(dayStart)),ranking=calculateRanking(rows,seps,options);
 assert.equal(daily.totalProducaoHoje,519);
 assert.equal(daily.totalPedidosHoje,519);assert.equal(daily.totalItensHoje,4361);
 assert.equal(ranking.totalPedidos,519);assert.equal(ranking.totalItens,4361);
 assert.equal(ranking.items.find(r=>r.separador_id==='6').total_pedidos,50);
 const other=calculateRanking(rows,seps,{startDate:'2026-12-10T03:00:00Z',endDate:'2026-12-11T02:59:59Z'});
 assert.equal(other.totalPedidos,0);assert.equal(other.totalItens,0);
 const wide=calculateRanking(rows,seps,{startDate:'2026-12-08T03:00:00Z',endDate:'2026-12-11T02:59:59Z'});
 assert.equal(wide.totalPedidos,519);assert.equal(wide.totalItens,4361);
});

