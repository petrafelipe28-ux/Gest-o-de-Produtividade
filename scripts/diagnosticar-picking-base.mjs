// Only reads an existing JSON backup. No DB module, secrets, network, or writes.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
async function load(path){const b=await build({absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));}
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
export async function diagnoseBase(data,day){
 if(!data||!Array.isArray(data.lancamentos)||!Array.isArray(data.caixas_base)||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw Error('Backup ou data inválida.');
 const {PickingBaseIndex,planPickingCompletion}=await load('server/pickingBaseReconciliation.ts');
 const {confirmedMaterialCount}=await load('src/utils/materialQuantity.ts');
 const {LaunchIndex}=await load('server/launchIndex.ts');
 const index=new PickingBaseIndex(),launchIndex=new LaunchIndex(),byOperator=new Map();
 const total={registros:0,pedidosProvisorios:0,itensConfirmados:0,conciliaveis:0,itensRecuperaveis:0,semBase:0,invalidos:0,divergentes:0,confirmadosDivergentes:0,diferencaBaseConfirmados:0};
 for(const row of data.lancamentos){
  if(!Number.isFinite(Date.parse(row.data))||fmt.format(new Date(row.data))!==day)continue;
  const key=String(row.separador_nome||'Sem identificação'),group=byOperator.get(key)||Object.fromEntries(Object.keys(total).map(k=>[k,0]));
  const record=(name,value=1)=>{group[name]+=value;total[name]+=value};
  record('registros');record('itensConfirmados',confirmedMaterialCount(row));
  const match=index.resolve(data.caixas_base,row);
  if(row.pedidoPendente){
   record('pedidosProvisorios');
   const duplicate=match.kind==='confirmed'&&launchIndex.candidates(data.lancamentos,[row.caixa,match.pedido]).some(other=>other.id!==row.id);
   if(match.kind==='confirmed'&&planPickingCompletion(row,match,duplicate,row.data)){record('conciliaveis');record('itensRecuperaveis',match.itens);}
   else if(match.kind==='missing')record('semBase');
   else if(match.kind==='invalid')record('invalidos');
   else record('divergentes');
  }else if(row.pickingSemHorario&&match.kind==='confirmed'&&match.itens!==row.itens){
   record('confirmadosDivergentes');record('diferencaBaseConfirmados',match.itens-confirmedMaterialCount(row));
  }
  byOperator.set(key,group);
 }
 return {data:day,origem:'Backup local, sem gravação',total,colaboradores:[...byOperator].map(([colaborador,values])=>({colaborador,...values})),observacao:'Itens recuperáveis são candidatos da Base Geral, não gravações confirmadas no diário. Divergências históricas precisam de revisão.'};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{const data=JSON.parse(await readFile(process.argv[2],'utf8'));console.log(JSON.stringify(await diagnoseBase(data,process.argv[3]||fmt.format(new Date())),null,2));}
 catch{console.error('Uso: node scripts/diagnosticar-picking-base.mjs backup.json AAAA-MM-DD. Nenhum dado alterado.');process.exitCode=1;}
}
