import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { getSaoPauloNow } from '../utils/dateUtils';
import { safeFetchJson } from '../utils/apiUtils';

type DailyTotals = { data: string; totalItensHoje: number; totalPedidosHoje: number; totalItensConfirmadosHoje?:number; pedidosProvisoriosHoje?:number; saldoItensInformadosHoje?:number; atualizadoEm: string; producaoInformada?: {data:string;fonte:string;totalPedidos:number;totalItens:number;colaboradores:Array<{colaborador:string;pedidos:number;itens:number}>} };

/** Daily production is independent of ranking filters and uses the complete server list. */
export const DailyProductionTotals: React.FC = () => {
  const { lancamentos, isConnected } = useApp();
  const [day, setDay] = useState(() => getSaoPauloNow().dateStr);
  const [result, setResult] = useState<DailyTotals | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  useEffect(() => {
    const clock = window.setInterval(() => setDay(getSaoPauloNow().dateStr), 1000);
    return () => window.clearInterval(clock);
  }, []);
  useEffect(() => {
    let disposed = false;
    let controller: AbortController | null = null;
    const refresh = async () => {
      if (document.visibilityState === 'hidden' || controller) return;
      controller = new AbortController();
      const current = controller;
      const timeout = window.setTimeout(() => current.abort(), 15000);
      setRefreshing(true);
      try {
        const data = await safeFetchJson<DailyTotals>('/api/lancamentos/resumo', { signal: current.signal, cache: 'no-store' }, 'Totais do dia indisponíveis');
        if (!Number.isFinite(data.totalItensHoje) || data.totalItensHoje < 0 || !Number.isInteger(data.totalPedidosHoje) || data.totalPedidosHoje < 0 || !Number.isFinite(Date.parse(data.atualizadoEm))) throw new Error('Resumo incompleto');
        if (!disposed) { setResult(data); setFailed(false); }
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        window.clearTimeout(timeout);
        controller = null;
        if (!disposed) setRefreshing(false);
      }
    };
    // Coalesce bursts of SSE updates; polling also recovers missed events, without Firestore reads.
    const debounce = window.setTimeout(refresh, 150);
    const interval = window.setInterval(refresh, 30000);
    const onVisible = () => { setDay(getSaoPauloNow().dateStr); void refresh(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      controller?.abort();
      window.clearTimeout(debounce);
      window.clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [lancamentos, isConnected, day]);
  const current = result?.data === day ? result : null;
  const report=current?.producaoInformada?.data===day ? current.producaoInformada : undefined;
  const number = (value: number | undefined) => value === undefined ? '—' : value.toLocaleString('pt-BR');
  const updated = current ? new Date(current.atualizadoEm).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
  return (
    <section aria-label="Totais de hoje" className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl shadow-md overflow-hidden">
      
      <table className="w-full text-left">
        <thead className="bg-[#1D101D] text-[#D4C3B3] text-[10px] uppercase"><tr><th className="px-4 pt-2 pb-1 w-1/2 font-semibold">Total de pedidos do dia</th><th className="px-4 pt-2 pb-1 font-semibold">Total de itens do dia</th></tr></thead>
        <tbody><tr className="text-[#F7EFE5] font-bold font-mono text-xl"><td className="px-4 py-2">{number(current?.totalPedidosHoje)}</td><td className="px-4 py-2">{number(current?.totalItensHoje)}</td></tr></tbody>
      </table>
      {report && <details open className="border-t border-[rgba(230,215,195,0.15)] px-4 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-[#D4C3B3]">Produção informada · {number(report.totalPedidos)} pedidos · {number(report.totalItens)} itens</summary>
        <p className="text-[10px] text-[#B8A898] py-1">Controle de picking de 07/12. Totais declarados, separados dos lançamentos confirmados acima. Não somar os dois controles.</p>
        <table className="w-full text-left text-xs">
          <thead className="text-[#D4C3B3]"><tr><th className="py-1">Colaborador</th><th className="text-right">Pedidos</th><th className="text-right">Itens</th></tr></thead>
          <tbody className="text-[#F7EFE5]">{report.colaboradores.map(row=><tr key={row.colaborador}><td className="py-1">{row.colaborador}</td><td className="text-right">{number(row.pedidos)}</td><td className="text-right font-semibold">{number(row.itens)}</td></tr>)}</tbody>
        </table>
      </details>}
      <div className="px-4 pb-2 flex flex-wrap justify-between gap-2 text-[10px] text-[#B8A898]">
       
        {current && ((current.pedidosProvisoriosHoje??0)>0||(current.saldoItensInformadosHoje??0)>0) && <span title="Materiais informados historicamente não são confirmação individual da Base Geral.">{number(current.totalItensConfirmadosHoje)} itens confirmados · {number(current.pedidosProvisoriosHoje)} provisórios{(current.saldoItensInformadosHoje??0)>0? ' · '+number(current.saldoItensInformadosHoje)+' itens de saldo histórico':''}</span>}
        <span role="status">{failed ? 'Atualização indisponível' + (current ? ` · Última confirmação às ${updated}` : '') : refreshing ? 'Atualizando…' : current ? `Atualizado às ${updated}` : 'Aguardando os totais do dia…'}</span>
      </div>
    </section>
  );
};
