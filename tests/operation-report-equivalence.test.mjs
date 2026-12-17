import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {build} from 'esbuild';
const baseline='e84dd256b257fb046a70c702ec5da74c2f3fb41b';
// Offline runners may use the exact file fetched from this pinned historical commit.
const before=process.env.PERFORMANCE_BASELINE_DB_FILE?readFileSync(process.env.PERFORMANCE_BASELINE_DB_FILE,'utf8'):execFileSync('git',['show',baseline+':server/db.ts'],{encoding:'utf8',maxBuffer:5_000_000});
const after=readFileSync('server/db.ts','utf8').replace(/\r\n/g,'\n');
const slice=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert.ok(start>=0&&end>start,a);return s.slice(start,end)};
async function fixture(source){
 const clock=slice(source,'// Helper to get formatted local time','/**\n * Calcula o desconto do intervalo de almoço');
 const metric=slice(source,source.includes('private buildOperationReportContext()')?'  private buildOperationReportContext()':'  private isDeletedConfirmation(','  public getTodosEstadosAtividade()');
 const report=slice(source,'  private intervaloAposCorte(','  public getStorageInfo()');
 const code=`import {calcularIntervaloComPausas,parseHoraToMs,getSaoPauloDayBoundaries} from './src/utils/dateUtils';
 import {resumirLotesConfirmados} from './server/lotePicklists';
 ${clock}
 export class Database{
 constructor(public data:any,public intervalosExcluidos=new Set<string>()){}
 requireLancamentosReady(){}
 getConfigTemposOperacao(){return this.data.config_tempos_operacao||{}}
 ${metric}
 ${report}
 }`;
 const result=await build({stdin:{contents:code,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
 return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))).Database;
}
const Old=await fixture(before),New=await fixture(after);
const date=(day,mins,seconds=0)=>new Date(Date.parse(day+'T00:00:00-03:00')+mins*60_000+seconds*1000).toISOString();
function dataSet(operators=19,days=5,rowsPerDay=45){
 const data={lancamentos:[],tempos_operacao:[],tempos_ociosos:[],separadores:[],reinicios_produtividade:[],estados_atividade:[],exclusoes_metricas_antigas:[],corte_metricas_data:'',config_tempos_operacao:{limiarPausaProlongadaMinutos:60}};
 for(let i=0;i<operators;i++){
  const op='op'+i;data.separadores.push({id:op,nome:'Colaborador '+i,ativo:i%5!==0});
  for(let day=0;day<days;day++){
   const dia='2026-12-'+String(3+day).padStart(2,'0');
   for(let j=0;j<rowsPerDay;j++){
    const lote='lote-confirmacao-'+i+'-'+day+'-'+Math.floor(j/3);
    const ts=date(dia,7*60+j*13,j%3);
    const confirmed=j%4!==0;
    data.lancamentos.push({id:op+'-'+day+'-'+j,separador_id:op,separador_nome:'Colaborador '+i,caixa:'cx'+i+'-'+day+'-'+j,pedido:'p'+i+'-'+day+'-'+j,itens:j%9, data:ts,createdAt:ts,pedidoPendente:j%11===0,...(confirmed?{loteConfirmacaoId:lote,loteConfirmadoEm:ts}:{})});
    if(j%9===0)data.tempos_operacao.push({id:'top_'+lote+'_123',loteId:lote,operadorId:op,timestampConfirmacao:ts});
   }
   data.tempos_operacao.push({id:'top_inexistente-confirmacao-'+i+'-123_123',loteId:'inexistente-confirmacao-'+i+'-123',operadorId:op,timestampConfirmacao:date(dia,8*60+7)});
   data.tempos_operacao.push({id:'del'+i+'-'+day,loteId:'del',loteExcluido:true,operadorId:op,timestampConfirmacao:date(dia,9*60+10)});
   data.tempos_operacao.push({id:'legacy'+i+'-'+day,loteId:'legado',operadorId:op,timestampConfirmacao:date(dia,13*60+42)});
   data.tempos_ociosos.push({separador_id:op,data:dia,hora_inicio:'09:00',hora_fim:'09:20',tipo:'pausa'},{separador_id:op,data:dia,hora_inicio:'09:10',hora_fim:'09:30',tipo:'pausa'});
   if(i%4===0)data.tempos_ociosos.push({separador_id:op,data:dia,hora_inicio:'14:10',hora_fim:null,tipo:'pausa'});
  }
  if(i%3===0)data.reinicios_produtividade.push({tipoEscopo:'individual',colaboradorId:op,dataInicio:'2026-12-07',dataFim:'2026-12-07',timestampReinicio:date('2026-12-07',10*60),timestampReinicioMs:Date.parse(date('2026-12-07',10*60)),adminNome:'Supervisor',periodo:'hoje'});
  if(i%4===0)data.estados_atividade.push({operadorId:op,status:'encerrado',encerradoEm:date('2026-12-07',15*60),encerradoPor:'Supervisor'});
 }
 return data;
}
test('relatórios completos e métricas idênticos à versão anterior: almoço, pausas sobrepostas, exclusões, reinícios, lotes e avulsos',()=>{
 const data=dataSet(9,5,40);const exclusion=new Set();
 const original=new Old(data);
 const initial=original.getRelatorioHistoricoBipes({dataInicio:'2026-12-07',dataFim:'2026-12-07'});
 const interval=initial.separadores.flatMap(x=>x.intervalos).find(Boolean);
 if(interval)exclusion.add(JSON.stringify([interval.operadorId,interval.id]));
 for(const cut of ['', '2026-12-06','2026-12-08']){
  data.corte_metricas_data=cut;
  for(const audit of [[],[{dataCorte:cut,dataOperacao:date('2026-12-05',12*60)}]]){
   data.exclusoes_metricas_antigas=audit;
   const a=new Old(data,exclusion),b=new New(data,exclusion);
   for(const params of [{dataInicio:'2026-12-07',dataFim:'2026-12-07'},{dataInicio:'2026-12-03',dataFim:'2026-12-07',periodo:'personalizado'},{dataInicio:'2026-12-07',dataFim:'2026-12-07',operadorId:'op3',limiarMinutos:15},{dataInicio:'2026-12-08',dataFim:'2026-12-08'}]){
    assert.deepEqual(b.getRelatorioHistoricoBipes(params),a.getRelatorioHistoricoBipes(params));
   }
   assert.deepEqual(b.getMetricasProdutividadeOperadores('2026-12-07'),a.getMetricasProdutividadeOperadores('2026-12-07'));
  }
 }
});
test('benchmark de cenário sintético com 19 operadores e 4275 lançamentos, mesma resposta integral',()=>{
 const data=dataSet(),a=new Old(data),b=new New(data);
 let start=performance.now();const old=a.getMetricasProdutividadeOperadores('2026-12-07');const oldMs=performance.now()-start;
 start=performance.now();const current=b.getMetricasProdutividadeOperadores('2026-12-07');const newMs=performance.now()-start;
 assert.deepEqual(current,old);
 console.log('BENCHMARK_OPERACAO '+JSON.stringify({rows:data.lancamentos.length,operations:data.tempos_operacao.length,beforeMs:Math.round(oldMs*100)/100,afterMs:Math.round(newMs*100)/100}));
});

