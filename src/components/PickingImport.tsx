import React,{useMemo,useState} from 'react';
import {Upload,X} from 'lucide-react';
import {parsePickingImport} from '../utils/parsePickingImport';
const todaySP=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const style='px-3 py-2 rounded-md border border-[#D4C3B3]/40 text-sm font-semibold';
export function PickingImport({onDone}:{onDone:(changed:boolean)=>void}){
  const [open,setOpen]=useState(false),[raw,setRaw]=useState(''),[allow,setAllow]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [skipPending,setSkipPending]=useState(false);
  const operationalDay=todaySP();
  const parsed=useMemo(()=>parsePickingImport(raw,operationalDay),[raw,operationalDay]);
  const groups=useMemo(()=>{
    const result=new Map<string,typeof parsed.rows>();
    for(const row of parsed.rows){const day=row.day||operationalDay;const list=result.get(day)||[];list.push(row);result.set(day,list);}
    return [...result.entries()].sort(([a],[b])=>a.localeCompare(b));
  },[parsed,operationalDay]);
  const run=async()=>{
    if(busy||parsed.errors.length||!parsed.rows.length||(parsed.pending.length&&!skipPending))return;
    const dates=groups.map(([day,rows])=>day+': '+rows.length).join('; ');
    if(!window.confirm('Conferir '+parsed.rows.length+' pedidos ('+dates+')? Os já lançados serão preservados. '+parsed.pending.length+' registros incompletos não serão importados.'))return;
    setBusy(true);setError('');setStatus('Iniciando conferência…');
    let checked=0,inserted=0,existing=0,provisional=0,uncertain=false;
    try{
      for(const [day,list] of groups){
       for(let offset=0;offset<list.length;offset+=32){
        const rows=list.slice(offset,offset+32).map(({caixa,pedido,name})=>({caixa,pedido,name}));
        const res=await fetch('/api/admin/picking/import',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({day,rows,allowProvisional:allow})});
        const result=await res.json().catch(()=>null);
        if(!res.ok||!result)throw Error(result?.error||'Conexão interrompida; o último lote ainda precisa ser conferido.');
        checked+=rows.length;
        if(result.replayed){existing+=rows.length;}else{inserted+=Number(result.totalInserted)||0;existing+=Number(result.duplicatesCount)||0;provisional+=Number(result.provisorios)||0;}
        setStatus('Conferidos '+checked+'/'+parsed.rows.length+' · '+inserted+' registrados no lote · '+existing+' já existentes · '+provisional+' provisórios');
        if(checked<parsed.rows.length)await new Promise(resolve=>window.setTimeout(resolve,2000));
       }
      }
      setStatus('Concluído: '+checked+' pedidos conferidos · '+inserted+' registrados nos lotes · '+existing+' já existentes · '+provisional+' provisórios.');
    }catch(e){uncertain=true;setError('Interrompido após '+checked+' pedidos conferidos. '+(e instanceof Error?e.message:'Falha de conexão.')+' Corrija o problema e repita a mesma lista; não serão duplicados.');}
    finally{setBusy(false);onDone(inserted>0||uncertain);}
  };
  return <>
    <button type="button" onClick={()=>setOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[rgba(230,215,195,0.15)] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold"><Upload size={14}/>Importar picking</button>
    {open&&<div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Importação administrativa de picking">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-auto rounded-xl bg-[#231523] border border-[#D4C3B3]/40 text-[#F7EFE5] p-5 space-y-4 shadow-lg">
        <div className="flex justify-between items-center"><h2 className="font-bold">Importação administrativa de picking</h2><button aria-label="Fechar" disabled={busy} onClick={()=>setOpen(false)}><X size={20}/></button></div>
        <p className="text-sm">Data operacional: {operationalDay}. Cole do Excel Caixa, Pedido, Colaborador e, opcionalmente, Data (DD/MM/AAAA ou AAAA-MM-DD). Com três colunas, usa-se o dia atual. Com quatro, cada data deve estar preenchida. Datas anteriores são aceitas sem inventar horário de bipe. Os materiais serão consultados na Base Geral.</p>
        <textarea value={raw} disabled={busy} onChange={e=>{setRaw(e.target.value);setSkipPending(false);setStatus('');setError('');}} rows={10} className="w-full bg-[#1A0E1A] rounded-md border border-[#D4C3B3]/40 p-3 font-mono text-xs" placeholder={'Caixa\tPedido\tColaborador'} />
        <p className="text-sm">{parsed.rows.length} pedidos únicos identificados · {parsed.duplicates} repetições exatas ignoradas · {parsed.pending.length} pendências.</p>
        {groups.length>0&&<p className="text-xs">Datas: {groups.map(([day,list])=>day.split('-').reverse().join('/')+': '+list.length).join(' · ')}</p>}
        {parsed.pending.length>0&&<div className="text-xs space-y-2 border border-amber-400/40 rounded-md p-2">
          <p>Registros incompletos não serão lançados. Confira caixa, pedido e data.</p>
          <div className="max-h-28 overflow-auto">{parsed.pending.map(p=><p key={p.line}>Linha {p.line} · {p.name} · {p.caixa||'sem caixa'} · {p.reason}</p>)}</div>
          <label className="flex gap-2 items-start"><input type="checkbox" checked={skipPending} disabled={busy} onChange={e=>setSkipPending(e.target.checked)}/>Conferir somente os {parsed.rows.length} pedidos completos e deixar {parsed.pending.length} registros pendentes.</label>
        </div>}
        {parsed.errors.length>0&&<p role="alert" className="text-sm text-rose-300">{parsed.errors.slice(0,5).join(' · ')}{parsed.errors.length>5?' · …':''}</p>}
        <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={allow} disabled={busy} onChange={e=>setAllow(e.target.checked)}/>Permitir pedidos provisórios se não houver quantidade confirmada na Base Geral (0 itens até conferência).</label>
        {status&&<p role="status" className="text-sm">{status}</p>}
        {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button className={style} disabled={busy} onClick={()=>setOpen(false)}>Fechar</button><button className={style+' bg-[#6E1534] disabled:opacity-40'} disabled={busy||!parsed.rows.length||parsed.errors.length>0||(parsed.pending.length>0&&!skipPending)} onClick={()=>void run()}>{busy?'Importando…':'Conferir e importar'}</button></div>
      </div>
    </div>}
  </>;
}
