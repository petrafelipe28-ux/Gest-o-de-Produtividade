import React,{useEffect,useState} from 'react';
type Resources={at:string;scope:string;primary:string;memory:{rss:number;heapUsed:number;heapTotal:number;external:number;peakRss:number;limit:number;limitSource:string;level:string};redis:{monthlyLimit:number;baselineKnown:boolean;monthlyReserved:number;remaining:number|null;dailyReserved:number;dailyAllowance:number;criticalReserve:number;estimatedCommands:number;exhaustionDays:number|null};firestore:{suspended:boolean;readLimit:number;writeLimit:number;readsReservedThisProcess:number;writesReservedThisProcess:number;quotaConfirmed:boolean};sync:{state:string;pendingChanges:number|null;pendingScope:string};cache:{hits:number;misses:number;hitRate:number|null;avoidedLookups:number};provider:{usedMemory:number|null;maxMemory:number|null;evictedKeys:number|null;policy:string|null}|null;warnings:string[]};
const count=(n:number|null|undefined)=>n==null?'Não confirmado':n.toLocaleString('pt-BR');
const mib=(n:number)=>`${(n/1024**2).toFixed(1)} MiB`;
export function ResourceCenter(){
 const [data,setData]=useState<Resources|null>(null),[error,setError]=useState(false);
 useEffect(()=>{
  let active=true,busy=false;const controller=new AbortController();
  const refresh=async()=>{if(busy||document.hidden)return;busy=true;try{const response=await fetch('/api/admin/resources',{credentials:'same-origin',cache:'no-store',signal:controller.signal});if(!response.ok)throw Error();const value=await response.json();if(active){setData(value);setError(false);}}catch{if(active)setError(true);}finally{busy=false;}};
  void refresh();const timer=window.setInterval(()=>void refresh(),30000);return()=>{active=false;controller.abort();window.clearInterval(timer);};
 },[]);
 if(!data)return <p className="text-sm" role="status">{error?'Não foi possível consultar os recursos. Nenhum dado operacional foi alterado.':'Consultando métricas em memória…'}</p>;
 const rows=[
  ['RAM atual / pico / limite',`${mib(data.memory.rss)} / ${mib(data.memory.peakRss)} / ${mib(data.memory.limit)}`],
  ['Heap usado / total / memória externa',`${mib(data.memory.heapUsed)} / ${mib(data.memory.heapTotal)} / ${mib(data.memory.external)}`],
  ['Origem do limite de RAM',data.memory.limitSource],
  ['Banco principal',data.primary],
  ['Redis: orçamento mensal reservado',`${count(data.redis.monthlyReserved)} / ${count(data.redis.monthlyLimit)}${data.redis.baselineKnown?'':' — referência anterior não confirmada'}`],
  ['Redis: restante estimado',count(data.redis.remaining)],
  ['Redis: reserva diária / teto dinâmico',`${count(data.redis.dailyReserved)} / ${count(data.redis.dailyAllowance)}`],
  ['Redis: reserva para operações críticas',count(data.redis.criticalReserve)],
  ['Redis: projeção de esgotamento',data.redis.exhaustionDays==null?'Aguardando referência e consumo':`${data.redis.exhaustionDays} dias (estimativa)`],
  ['Redis: RAM / limite',data.provider?.usedMemory&&data.provider?.maxMemory?`${mib(data.provider.usedMemory)} / ${mib(data.provider.maxMemory)}`:'Não confirmado'],
  ['Redis: evictions / política',`${count(data.provider?.evictedKeys)} / ${data.provider?.policy||'Não confirmada'}`],
  ['Firestore: estado',data.firestore.suspended?'Suspenso por REDIS_PRIMARY_TEMPORARY':'Protegido por orçamento preventivo'],
  ['Firestore: leituras / gravações reservadas nesta execução',`${count(data.firestore.readsReservedThisProcess)} / ${count(data.firestore.writesReservedThisProcess)}`],
  ['Firestore: limites preventivos diários',`${count(data.firestore.readLimit)} leituras / ${count(data.firestore.writeLimit)} gravações; cota do projeto não certificada`],
  ['Sincronização',data.sync.state],
  ['Caixas complementares pendentes conhecidas',count(data.sync.pendingChanges)],
  ['Cache: acertos / consultas',`${count(data.cache.hits)} / ${count(data.cache.hits+data.cache.misses)}${data.cache.hitRate==null?'':` (${(data.cache.hitRate*100).toFixed(1)}%)`}`],
  ['Recomputações evitadas pelo cache',count(data.cache.avoidedLookups)]
 ];
 return <section className="space-y-4 text-xs" aria-label="Central de Recursos">
  <p className="font-bold text-sm">Central de Recursos</p>
  <p>{data.scope} Atualizado em {new Date(data.at).toLocaleTimeString('pt-BR')}.</p>
  {error&&<p role="alert" className="text-amber-700 dark:text-amber-300">Consulta indisponível; exibindo a última medição recebida.</p>}
  <div className="rounded-xl border border-[#E08B2B]/30 overflow-hidden"><table className="w-full text-left"><tbody>{rows.map(([label,value])=><tr key={label} className="border-b border-[#E08B2B]/15 last:border-0"><th className="p-3 font-semibold w-1/2">{label}</th><td className="p-3 break-words">{value}</td></tr>)}</tbody></table></div>
  <p>{data.sync.pendingScope}. A central não consulta coleções nem inicia sincronizações.</p>
  {data.warnings.map(warning=><p key={warning} className="rounded-lg p-3 bg-amber-500/10 border border-amber-600/30">{warning}</p>)}
 </section>;
}
