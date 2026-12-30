import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
async function load(path){const b=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));}
const {PickingBaseIndex,planPickingCompletion}=await load('server/pickingBaseReconciliation.ts');
const {positiveMaterials,confirmedMaterialCount}=await load('src/utils/materialQuantity.ts');
const {planCaixasImport}=await load('server/caixasImportPlan.ts');
const {calculateRanking}=await load('server/ranking.ts');
const {summarizeLaunches}=await load('server/launchSummary.ts');
const original={id:'x',caixa:'1669092518',pedido:'',itens:0,pedidoPendente:true,data:'2026-12-11T03:00:00.000Z',separador_id:'s',separador_nome:'TESTE',pickingSemHorario:true,autor:'Administrador',createdAt:'2026-12-11T15:00:00Z'};
const base={id:'cx_x',caixa:original.caixa,pedido:'545950928',itens:7,data_captacao:'2026-12-10',updatedAt:'2026-12-10'};
test('identificação exata: caixa sem pedido, quantidade real, e nova revisão da base',()=>{
 const index=new PickingBaseIndex();
 assert.equal(index.resolve([],original).kind,'missing');
 assert.deepEqual(index.resolve([base],original),{kind:'confirmed',pedido:base.pedido,itens:7});
 assert.deepEqual(index.resolve([{...base,itens:19}],original),{kind:'confirmed',pedido:base.pedido,itens:19});
 assert.equal(index.resolve([base],{...original,pedido:'545950929'}).kind,'conflict');
 assert.equal(index.resolve([base],{caixa:'1669092519',pedido:base.pedido}).kind,'conflict');
});
test('empty base does not fabricate a picking confirmation and accepts a later valid import',()=>{
 const index=new PickingBaseIndex(),missing=index.resolve([],original);
 assert.equal(missing.kind,'missing');assert.equal(planPickingCompletion(original,missing,false,'2026-12-12T15:00:00Z'),null);
 const planned=planCaixasImport([],[base],'2026-12-12T15:00:00Z');
 assert.equal(planned.inserted,1);assert.equal(index.resolve(planned.toSave,original).kind,'confirmed');
});
test('duplicidade de caixa ou pedido e dados inválidos nunca confirmam materiais',()=>{
 const index=new PickingBaseIndex();
 assert.equal(index.resolve([base,{...base,id:'outro'}],original).kind,'conflict');
 assert.equal(index.resolve([base,{...base,caixa:'1669092519'}],original).kind,'conflict');
 for(const itens of [0,-2,1.5,undefined,null,'','abc','1.2',true])assert.equal(index.resolve([{...base,itens}],original).kind,'invalid');
 for(const value of [0,-2,1.5,undefined,null,'','abc','1.2',true])assert.equal(positiveMaterials(value),null);
 assert.equal(positiveMaterials(' 7 '),7);
 assert.throws(()=>planCaixasImport([],[{...base,itens:0}],'2026-12-10'),/Quantidade/);
});
test('complemento preserva identificação, data, operador, autoria e não cria bipes',()=>{
 const index=new PickingBaseIndex(),result=index.resolve([base],original);
 const before=JSON.stringify(original),next=planPickingCompletion(original,result,false,'2026-12-12T15:00:00Z');
 assert.equal(JSON.stringify(original),before);
 assert.deepEqual([next.id,next.caixa,next.pedido,next.itens,next.pedidoPendente,next.data,next.separador_id,next.autor,next.createdAt,next.pickingSemHorario],[original.id,original.caixa,base.pedido,7,false,original.data,original.separador_id,original.autor,original.createdAt,true]);
 assert.equal(planPickingCompletion(next,result,false,'x'),null);
 assert.equal(planPickingCompletion(original,result,true,'x'),null);
 assert.equal(planPickingCompletion({...original,loteConfirmacaoId:'real'},result,false,'x'),null);
 assert.equal(planPickingCompletion({...original,itens:4},result,false,'x'),null);
});
test('nova produção em qualquer data atualiza resumo e ranking por caixa sem constante diária',()=>{
 const next=planPickingCompletion(original,new PickingBaseIndex().resolve([base],original),false,'2026-12-12T15:00:00Z');
 const seps=[{id:'s',nome:'TESTE',ativo:true}];
 const options={startDate:original.data,endDate:'2026-12-12T02:59:59.999Z'};
 const prior=summarizeLaunches([original],new Date(original.data)),after=summarizeLaunches([next],new Date(original.data));
 assert.deepEqual([prior.totalPedidosHoje,prior.totalItensHoje,prior.pedidosProvisoriosHoje],[1,0,1]);
 assert.deepEqual([after.totalPedidosHoje,after.totalItensHoje,after.totalItensConfirmadosHoje,after.pedidosProvisoriosHoje],[1,7,7,0]);
 const ranked=calculateRanking([next],seps,options);
 assert.deepEqual([ranked.totalPedidos,ranked.totalItens,ranked.totalItensConfirmados,ranked.pedidosProvisorios],[1,7,7,0]);
 assert.equal(ranked.items[0].score,1);
 assert.equal(confirmedMaterialCount({...next,itens:0}),0);
 assert.equal(confirmedMaterialCount({...next,pedidoPendente:true}),0);
});

test('calendar uses São Paulo regardless of browser zone; custom days include full production',async()=>{
 const {getPeriodDates}=await load('src/utils/dateUtils.ts');
 const now=new Date('2026-12-10T01:30:00Z');
 assert.deepEqual(getPeriodDates('hoje',undefined,undefined,now),{startDate:'2026-12-09T03:00:00.000Z',endDate:'2026-12-10T02:59:59.999Z',label:'Hoje'});
 assert.equal(getPeriodDates('ontem',undefined,undefined,now).startDate,'2026-12-08T03:00:00.000Z');
 assert.equal(getPeriodDates('esta_semana',undefined,undefined,now).startDate,'2026-12-07T03:00:00.000Z');
 assert.equal(getPeriodDates('este_mes',undefined,undefined,now).startDate,'2026-12-01T03:00:00.000Z');
 assert.equal(getPeriodDates('personalizado','2026-12-09','2026-12-09',now).endDate,'2026-12-10T02:59:59.999Z');
});
test('Excel materials column recognized, blank or fractional quantities cannot become one',async()=>{
 const {parseBaseFile,detectColumnMapping}=await load('src/utils/importParser.ts');
 const XLSX=await import('xlsx');
 assert.equal(detectColumnMapping(['Caixa','Pedido','Materiais']).itensKey,'Materiais');
 assert.equal(detectColumnMapping(['Caixa','Pedido','Rota']).itensKey,undefined);
 const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet([['Caixa','Pedido','Materiais'],['1669092518','545950928',7],['1669092519','545950929',''],['1669092520','545950930',1.5]]);
 XLSX.utils.book_append_sheet(wb,ws,'Dados');
 const bytes=XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
 const parsed=await parseBaseFile(new File([bytes],'base.xlsx'),new Set());
 assert.equal(parsed.summary.novas,1);assert.equal(parsed.summary.invalidas,2);
 assert.equal(parsed.rows[0].itens,7);
 assert.ok(parsed.rows.slice(1).every(r=>r.status==='invalido'&&r.itens===0));
});

test('diagnóstico offline informa materiais recuperáveis sem alterar backup nem imprimir pedidos',async()=>{
 const {diagnoseBase}=await import('../scripts/diagnosticar-picking-base.mjs');
 const data={lancamentos:[original],caixas_base:[base]};
 const before=JSON.stringify(data),result=await diagnoseBase(data,'2026-12-11');
 assert.equal(result.total.pedidosProvisorios,1);assert.equal(result.total.itensRecuperaveis,7);assert.equal(result.total.conciliaveis,1);
 assert.equal(JSON.stringify(data),before);assert.ok(!JSON.stringify(result).includes(base.pedido));assert.ok(!JSON.stringify(result).includes(base.caixa));
});

test('ranking and summary agree on order identity and unknown quantity across dates',()=>{
 const rows=[{...original,id:'A',caixa:'C1',pedido:' ABC ',pedidoPendente:false,itens:3},{...original,id:'B',caixa:'C2',pedido:'abc',pedidoPendente:false,itens:2},{...original,id:'C',caixa:'C3',pedido:'',pedidoPendente:false,itens:0},{...original,id:'D',caixa:'C4',pedido:'',pedidoPendente:true,itens:100}];
 const seps=[{id:'s',nome:'TESTE',ativo:true}],options={startDate:original.data,endDate:'2026-12-12T02:59:59.999Z'};
 const daily=summarizeLaunches(rows,new Date(original.data)),ranking=calculateRanking(rows,seps,options);
 assert.equal(daily.totalPedidosHoje,2);assert.equal(ranking.totalPedidos,2);
 assert.equal(daily.totalItensHoje,5);assert.equal(ranking.totalItens,5);
 assert.equal(ranking.items[0].total_pedidos,2);
});
