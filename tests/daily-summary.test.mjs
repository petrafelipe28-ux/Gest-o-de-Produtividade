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
 assert.equal(report.producaoInformada.totalPedidos,479);
 assert.equal(report.producaoInformada.totalItens,3389);
 assert.equal(report.producaoInformada.colaboradores.length,8);
 const actual=summarizeLaunches([{data:now.toISOString(),pedido:'545123456',itens:10}],now);
 assert.equal(actual.totalPedidosHoje,1);assert.equal(actual.totalItensHoje,10);
 assert.equal(actual.producaoInformada.totalPedidos,479);
 assert.equal(summarizeLaunches([],new Date('2026-12-08T03:00:00Z')).producaoInformada,undefined);
});
