// Local and read-only. Imports only pure calculations; never db.ts or credentials.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
async function load(path){
 const compiled=await build({absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});
 return import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
}
export async function diagnosePicking(data){
 if(!data||!Array.isArray(data.lancamentos)||!Array.isArray(data.separadores))throw Error('invalid');
 const [{calculateRanking},{summarizeLaunches},{currentPickingRows},{normalizePickingName}]=await Promise.all([
  load('server/ranking.ts'),load('server/launchSummary.ts'),load('src/utils/declaredPicking0912.ts'),load('src/utils/picking0712.ts')
 ]);
 const start='2026-12-09T03:00:00.000Z',end='2026-12-10T02:59:59.999Z';
 const rows=data.lancamentos.filter(r=>Date.parse(r.data)>=Date.parse(start)&&Date.parse(r.data)<=Date.parse(end));
 const ranking=calculateRanking(data.lancamentos,data.separadores,{startDate:start,endDate:end});
 const summary=summarizeLaunches(data.lancamentos,new Date(start));
 const collaborators=currentPickingRows.map(report=>{
  const actual=rows.filter(r=>normalizePickingName(r.separador_nome||'')===report.name);
  const matches=ranking.items.filter(r=>normalizePickingName(r.separador_nome)===report.name);
  const item=matches.length===1?matches[0]:null;
  return {colaborador:report.name,registros:actual.length,provisorios:actual.filter(r=>r.pedidoPendente).length,
   itensConfirmados:actual.reduce((n,r)=>n+(!r.pedidoPendente&&Number.isFinite(Number(r.itens))&&Number(r.itens)>=0?Number(r.itens):0),0),
   pedidosControle:report.pedidos,itensControle:report.itens,pedidosCalculados:item?.total_pedidos??null,itensCalculados:item?.total_itens??null,
   diferencaPedidos:item?item.total_pedidos-report.pedidos:null,diferencaItens:item?item.total_itens-report.itens:null,
   cadastrosComMesmoNome:data.separadores.filter(r=>normalizePickingName(r.nome||'')===report.name).length};
 });
 return {data:'2026-12-09',origem:'JSON local; nenhuma consulta ou gravação em produção',
  controleInformado:{pedidos:518,itens:4356},registrosDoDia:rows.length,
  resumoCalculado:{pedidos:summary.totalPedidosHoje,itens:summary.totalItensHoje},
  rankingCalculado:{pedidos:ranking.totalPedidos,itens:ranking.totalItens},colaboradores:collaborators,
  coincideComControle:ranking.totalPedidos===518&&ranking.totalItens===4356&&collaborators.every(r=>r.diferencaPedidos===0&&r.diferencaItens===0),
  observacao:'Saldos declarados não comprovam itens por caixa. Diferenças também podem representar novas bipagens posteriores ao controle.'};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{
  if(!process.argv[2])throw Error('missing');
  const data=JSON.parse(await readFile(process.argv[2],'utf8'));
  console.log(JSON.stringify(await diagnosePicking(data),null,2));
 }catch{
  console.error('Não foi possível analisar. Uso: node scripts/diagnosticar-ranking-0912.mjs backup.json. Nenhum arquivo foi modificado.');
  process.exitCode=1;
 }
}
