import React,{useEffect,useMemo,useState} from 'react';
import {Upload,X} from 'lucide-react';
import {parsePickingImport} from '../utils/parsePickingImport';
const todaySP=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const style='px-3 py-2 rounded-md border border-[#D4C3B3]/40 text-sm font-semibold';
// Only retry a server-confirmed pre-handler session failure. Unknown acknowledgements
// are never automatically treated as unsuccessful or successful writes.
async function postPicking(path:string,payload:unknown,onRetry?:()=>void){
 const body=JSON.stringify(payload);
 for(let attempt=0;;attempt++){
  const res=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body});
  const result=await res.json().catch(()=>null);
  if(res.status===503&&result?.sessionValidationUnavailable===true&&result.code!=='REDIS_BUDGET'&&attempt<2){onRetry?.();await new Promise(resolve=>window.setTimeout(resolve,attempt===0?3000:8000));continue;}
  return {res,result};
 }
}
export function PickingImport({onDone}:{onDone:(changed:boolean)=>void}){
  const [open,setOpen]=useState(false),[raw,setRaw]=useState(''),[allow,setAllow]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [referenceDay,setReferenceDay]=useState(todaySP),[allowInactive,setAllowInactive]=useState(false),[correctDate,setCorrectDate]=useState(false);
  const [baseCheck,setBaseCheck]=useState<{checked:number;confirmed:number;remoteConfirmed:number;issues:{caixa:string;pedido:string;kind:string;origem?:string}[]}|null>(null);
  const [audit,setAudit]=useState<{baseOficial?:number;baseComplementar?:number;baseOperacional?:number;ultimaConsultaRemota?:{consultados:number;encontrados:number;ausentes:number;divergentes:number;invalidos:number;indisponiveis:number};pendentes:number;conciliaveis:number;semBase:number;divergentes:number;invalidos:number;basePronta:boolean;baseValidada:boolean;divergenciasConfirmados?:{pedidos:number;itensLancados:number;itensBase:number;semCorrespondencia:number};ultimaExecucao?:{conferidos:number;confirmados:number;falhas:number;atualizadoEm:string}}|null>(null);
  useEffect(()=>{if(!open||busy)return;let active=true;const refresh=async()=>{try{const res=await fetch('/api/admin/picking/status',{credentials:'same-origin',cache:'no-store'});if(!res.ok)throw Error();const data=await res.json();if(active)setAudit(data);}catch{if(active)setAudit(null);}};void refresh();const interval=window.setInterval(refresh,15000);return()=>{active=false;window.clearInterval(interval);};},[open,busy]);
  const parsed=useMemo(()=>parsePickingImport(raw,referenceDay,todaySP()),[raw,referenceDay]);
  const eligible=parsed.eligibleRows;
  const pending=eligible.filter(row=>!row.pedido).length;
  const days=[...new Set(eligible.flatMap(row=>row.captureDay?[row.captureDay]:[]))].sort();
  const conflictLines=parsed.conflicts.reduce((sum,entry)=>sum+entry.lines.length,0);
  const checkBase=async()=>{
    if(busy||parsed.blockingErrors.length||!eligible.length)return;
    setBusy(true);setBaseCheck(null);setError('');setStatus('Conferindo a base sem registrar produção…');
    let checked=0,confirmed=0,remoteConfirmed=0;const issues:{caixa:string;pedido:string;kind:string;origem?:string}[]=[];
    try{
      for(let i=0;i<eligible.length;i+=32){
        const rows=eligible.slice(i,i+32).map(({caixa,pedido})=>({caixa,pedido}));
        try{
        const {res,result}=await postPicking('/api/admin/picking/check-base',{rows});
        if(!res.ok||!Array.isArray(result?.resultados))throw Error(result?.error||'Conferência indisponível.');
        for(const row of result.resultados){if(row.kind==='confirmed'){confirmed++;if(row.origem==='consulta-remota')remoteConfirmed++;}else issues.push(row);}
        }catch{for(const row of rows)issues.push({...row,kind:'unavailable'});}
        checked+=rows.length;setBaseCheck({checked,confirmed,remoteConfirmed,issues:[...issues]});
        setStatus('Conferidos '+checked+'/'+eligible.length+' na base. Nenhum lançamento gravado.');
      }
    }catch(error){setError(error instanceof Error?error.message:'Conferência interrompida.');}finally{setBusy(false);}
  };
  const run=async()=>{
    if(busy||parsed.blockingErrors.length||!eligible.length)return;
    if(!window.confirm((conflictLines?conflictLines+' linha(s) em conflito serão excluídas desta operação, incluindo todas as ocorrências de cada identificação ambígua. Confira a tabela antes de continuar. Nenhuma será gravada.\n\n':'')+'Conferir '+eligible.length+' caixas para produção de '+referenceDay+'? '+pending+' sem pedido; '+parsed.skipped+' linhas sem identificação ignoradas. '+(correctDate?'Corrigir a data dos registros administrativos elegíveis de 07/12 para 09/12, preservando o ID.':'As caixas existentes serão preservadas ou complementadas.')))return;
    setBusy(true);setError('');setStatus('Iniciando conferência…');
    let checked=0,inserted=0,updated=0,existing=0,provisional=0,uncertain=false;
    const failures:string[]=[];
    let rejected=0;
    try{
      const batches=Array.from({length:Math.ceil(eligible.length/32)},(_,i)=>({day:referenceDay,rows:eligible.slice(i*32,i*32+32).map(({day:_,...row})=>row)}));
      for(const [index,{day,rows}] of batches.entries()){
        const {res,result}=await postPicking('/api/admin/picking/import',{day,rows,allowProvisional:allow,allowInactiveHistorical:allowInactive,captureMode:true,correctProductionDate:correctDate},()=>setStatus('Redis temporariamente indisponível; repetindo a validação segura do lote…'));
        if(!res.ok||!result){
          if(Array.isArray(result?.pendencias)&&result.pendencias.length){failures.push(...result.pendencias.map((p:{motivo:string})=>p.motivo));rejected+=rows.length;checked+=rows.length;setStatus('Conferidos '+checked+'/'+eligible.length+' · '+rejected+' em lotes recusados · '+inserted+' registrados');continue;}
          throw Error(result?.error||'Conexão interrompida; o último lote ainda precisa ser conferido.');
        }
        checked+=rows.length;
        if(result.replayed){existing+=rows.length;}else{inserted+=Number(result.totalInserted)||0;existing+=Number(result.duplicatesCount)||0;provisional+=Number(result.provisorios)||0;updated+=Number(result.totalUpdated)||0;}
        setStatus('Conferidos '+checked+'/'+eligible.length+' · '+inserted+' registrados no lote · '+updated+' complementados · '+existing+' já existentes · '+provisional+' provisórios');
        if(index+1<batches.length)await new Promise(resolve=>window.setTimeout(resolve,2000));
      }
      if(failures.length)setError(failures.length+' pendência(s); lotes com pendências não foram gravados. '+failures.join(' · '));
      setStatus((failures.length?'Conferência com pendências: ':'Concluído: ')+checked+' pedidos conferidos · '+rejected+' em lotes recusados · '+inserted+' registrados nos lotes · '+updated+' complementados · '+existing+' já existentes · '+provisional+' provisórios.');
    }catch(e){uncertain=true;setError('Interrompido após '+checked+' pedidos conferidos. '+(e instanceof Error?e.message:'Falha de conexão.')+' '+(eligible.length-checked)+' ainda sem conferência concluída. '+(failures.length?failures.length+' pendência(s) já encontradas: '+failures.join(' · ')+'. ':'')+' Repita a mesma lista; os registros confirmados não serão duplicados.');}
    finally{setBusy(false);onDone(inserted>0||updated>0||uncertain);}
  };
  return <>
    <button type="button" onClick={()=>{setReferenceDay(todaySP());setCorrectDate(false);setOpen(true);}} className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[rgba(230,215,195,0.15)] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold"><Upload size={14}/>Importar picking</button>
    {open&&<div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Importação administrativa de picking">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-auto rounded-xl bg-[#231523] border border-[#D4C3B3]/40 text-[#F7EFE5] p-5 space-y-4 shadow-lg">
        <div className="flex justify-between items-center"><h2 className="font-bold">Importação administrativa de picking</h2><button aria-label="Fechar" disabled={busy} onClick={()=>setOpen(false)}><X size={20}/></button></div>
        <p className="text-sm">Copie Caixa, Pedido, Colaborador e, opcionalmente, Data de captação. A produção será registrada na data de produção selecionada, não na data de captação. O pedido e os materiais serão buscados pela identificação exata na Base Geral; provisórios elegíveis serão conciliados automaticamente quando a base estiver disponível.</p>
        <label className="flex gap-2 items-center text-sm">Data de produção (padrão: hoje)<input type="date" value={referenceDay} max={todaySP()} disabled={busy} onChange={e=>{setReferenceDay(e.target.value);setCorrectDate(false);setBaseCheck(null);setStatus('');setError('');}} className={style+' bg-[#1A0E1A]'}/></label>
        <textarea value={raw} disabled={busy} onChange={e=>{setRaw(e.target.value);setBaseCheck(null);setStatus('');setError('');}} rows={10} className="w-full bg-[#1A0E1A] rounded-md border border-[#D4C3B3]/40 p-3 font-mono text-xs" placeholder={'Caixa\tPedido\tColaborador'} />
        <p className="text-sm">{eligible.length} pedidos sem conflito elegíveis · {conflictLines} linhas em conflito retidas · {parsed.duplicates} repetições exatas ignoradas · {pending} caixas sem pedido · {parsed.skipped} linhas sem identificação ignoradas.</p>
        {audit&&<p className="text-xs text-[#D4C3B3]">Histórico: {audit.pendentes} provisórios · {audit.conciliaveis} conciliáveis na base atual · {audit.semBase} sem correspondência na cópia local · {audit.divergentes} divergentes · {audit.invalidos} inválidos.{!audit.baseValidada&&' Base sem verificação atual; confira a origem.'}{audit.ultimaExecucao&&' Última conciliação: '+audit.ultimaExecucao.confirmados+' confirmados / '+audit.ultimaExecucao.falhas+' não confirmados.'}</p>}
        {audit&&audit.baseOficial!==undefined&&<p className="text-xs">Base oficial em memória: {audit.baseOficial} · complemento pendente: {audit.baseComplementar} · total operacional: {audit.baseOperacional}. {audit.ultimaConsultaRemota&&'Última consulta remota: '+audit.ultimaConsultaRemota.encontrados+' encontrados / '+audit.ultimaConsultaRemota.ausentes+' ausentes / '+audit.ultimaConsultaRemota.indisponiveis+' indisponíveis.'}</p>}
        {baseCheck&&<div className="text-xs space-y-1"><p>{baseCheck.checked} conferidos · {baseCheck.confirmed} caixas com materiais identificados ({baseCheck.remoteConfirmed} encontradas na fonte permanente fora da cópia local) · {baseCheck.issues.length} pendências (não é confirmação de gravação).</p>{baseCheck.issues.length>0&&<div className="max-h-40 overflow-auto"><table className="w-full text-left"><thead><tr><th>Caixa</th><th>Pedido</th><th>Motivo</th></tr></thead><tbody>{baseCheck.issues.map(row=><tr key={row.caixa}><td>{row.caixa}</td><td>{row.pedido}</td><td>{({missing:'Ausente na fonte consultada',invalid:'Dados inválidos',conflict:'Identificação divergente',unavailable:'Consulta indisponível'} as Record<string,string>)[row.kind]||row.kind}</td></tr>)}</tbody></table></div>}</div>}
        {audit?.divergenciasConfirmados&&audit.divergenciasConfirmados.pedidos>0&&<p className="text-xs text-amber-300">Hoje: {audit.divergenciasConfirmados.pedidos} pedidos administrativos já confirmados têm quantidade diferente na base atual ({audit.divergenciasConfirmados.itensLancados} lançados / {audit.divergenciasConfirmados.itensBase} na base). Confira a origem antes de corrigir histórico.</p>}
        <p className="text-xs">Datas de captação informadas: {days.length?days.join(', '):'nenhuma'} · Produção: {referenceDay}</p>
        {parsed.blockingErrors.length>0&&<div role="alert" className="text-sm text-rose-300 max-h-40 overflow-auto">{parsed.blockingErrors.map((message,i)=><p key={i}>{message}</p>)}</div>}
        {parsed.conflicts.length>0&&<div role="alert" className="text-xs text-rose-300 space-y-1"><p>{conflictLines} linhas em conflito. Nenhuma ocorrência ambígua será importada. Confira os dados originais; as demais podem ser conferidas e importadas separadamente após sua confirmação.</p><div className="max-h-48 overflow-auto"><table className="w-full text-left"><thead><tr><th>Linhas</th><th>Caixa</th><th>Pedido</th><th>Colaborador</th><th>Captação</th></tr></thead><tbody>{parsed.conflicts.map(({row,lines})=><tr key={lines[0]}><td>{lines.join(', ')}</td><td>{row.caixa}</td><td>{row.pedido||'—'}</td><td>{row.name}</td><td>{row.captureDay||'—'}</td></tr>)}</tbody></table></div></div>}
        <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={allow} disabled={busy} onChange={e=>setAllow(e.target.checked)}/>Permitir caixas/pedidos provisórios (pedido 0 ou materiais não confirmados, sem inventar valores).</label>
        <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={allowInactive} disabled={busy} onChange={e=>setAllowInactive(e.target.checked)}/>Autorizar produção histórica de colaborador atualmente inativo, sem reativá-lo.</label>
        {referenceDay==='2026-12-09'&&<label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={correctDate} disabled={busy} onChange={e=>setCorrectDate(e.target.checked)}/>Corrigir produção deste picking de 07/12 para 09/12 (somente registros administrativos elegíveis; não duplica nem altera bipes reais).</label>}
        {status&&<p role="status" className="text-sm">{status}</p>}
        {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button className={style} disabled={busy} onClick={()=>setOpen(false)}>Fechar</button><button className={style} disabled={busy||!eligible.length||parsed.blockingErrors.length>0} onClick={()=>void checkBase()}>Conferir base sem importar</button><button className={style+' bg-[#6E1534] disabled:opacity-40'} disabled={busy||!eligible.length||parsed.blockingErrors.length>0} onClick={()=>void run()}>{busy?'Importando…':'Conferir e importar'}</button></div>
      </div>
    </div>}
  </>;
}
