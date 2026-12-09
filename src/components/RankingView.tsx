import { DailyProductionTotals } from './DailyProductionTotals';
import { RankingRace } from './RankingRace';
import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import {
  Trophy,
  Filter,
  FileSpreadsheet,
  Download,
  ChevronRight,
  CarFront,
  X
} from 'lucide-react';
import { RankingSummary, RankingItem, PeriodoFiltro, Lancamento } from '../types';
import { formatDateTimeSP } from '../utils/dateUtils';
import { exportRanking } from '../utils/exportUtils';

export const RankingView: React.FC = () => {
  const { getRanking, getCachedRanking, lancamentos } = useApp();

  const [periodo, setPeriodo] = useState<PeriodoFiltro>('hoje');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'race'>('table');

  const [rankingResult, setRankingData] = useState<RankingSummary | null>(() => getCachedRanking('hoje', undefined, undefined, true) || null);
  const filterKey = JSON.stringify([periodo, customStart, customEnd, onlyActive]);
  const [resultFilter, setResultFilter] = useState(rankingResult ? filterKey : '');
  const rankingData = resultFilter === filterKey ? rankingResult : null;
  const [loading, setLoading] = useState(true);

  // Selected collaborator for detail modal
  const [selectedColab, setSelectedColab] = useState<RankingItem | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const previousFilter = useRef(filterKey);
  useEffect(() => {
    let active = true;
    const filter = JSON.stringify([periodo, customStart, customEnd, onlyActive]);
    if (filter !== previousFilter.current) setRankingData(null);
    previousFilter.current = filter;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      getRanking(periodo, customStart, customEnd, onlyActive)
        .then(summary => { if (active) { setRankingData(summary); setResultFilter(filter); } })
        .catch(err => { if (active) setError(err?.message || 'Não foi possível carregar o ranking.'); })
        .finally(() => { if (active) setLoading(false); });
    }, rankingData ? 1800 : 150);
    // Old responses must never overwrite a newer filter or an unmounted view.
    return () => { active = false; window.clearTimeout(timer); };
  }, [periodo, customStart, customEnd, onlyActive, getRanking, retry]);

  // Recover a missed SSE update or a day rollover while the ranking stays open.
  useEffect(()=>{const refresh=()=>{if(document.visibilityState==='visible')setRetry(n=>n+1);};const timer=window.setInterval(refresh,60_000);window.addEventListener('focus',refresh);return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[]);
  const items = rankingData?.items || [];


  // Helper for status badge color - Discreet & Executive
  const getClassBadge = (classificacao: RankingItem['classificacao']) => {
    switch (classificacao) {
      case 'Alta Performance':
        return 'bg-[#2D8A66]/20 text-[#2D8A66] border-[#2D8A66]/40 font-bold';
      case 'Dentro do Esperado':
        return 'bg-[#2C1A2C] text-[#F7EFE5] border-[rgba(230,215,195,0.2)] font-semibold';
      case 'Abaixo do Esperado':
        return 'bg-[#9E3B4D]/20 text-[#9E3B4D] border-[#9E3B4D]/40 font-bold';
    }
  };

  const getProgressBarColor = (classificacao: RankingItem['classificacao']) => {
    switch (classificacao) {
      case 'Alta Performance':
        return 'bg-[#2D8A66]';
      case 'Dentro do Esperado':
        return 'bg-[#E08B2B]';
      case 'Abaixo do Esperado':
        return 'bg-[#9E3B4D]';
    }
  };

  // Get collaborator's launched boxes in the period
  const selectedColabLaunches: Lancamento[] = (selectedColab && Array.isArray(selectedColab.lancamentos_ids))
    ? lancamentos.filter(l => l && selectedColab.lancamentos_ids.includes(l.id))
    : [];

  return (
    <div className="space-y-4 text-[#F7EFE5]">
      <DailyProductionTotals />
      {error && <div role="alert" className="rounded-lg border border-rose-300 p-3 text-sm">
        {error} {rankingData && 'Exibindo a última consulta concluída.'}
        <button type="button" className="ml-3 underline" onClick={() => setRetry(n => n + 1)}>Tentar novamente</button>
      </div>}
      {loading && rankingData && <p role="status" className="text-xs opacity-70">Atualizando ranking…</p>}
      {rankingData && ((rankingData.pedidosProvisorios??0)>0||(rankingData.saldoItensInformados??0)>0) && <p className="text-xs text-[#D4C3B3]">{rankingData.totalItensConfirmados?.toLocaleString('pt-BR')} itens confirmados · {rankingData.pedidosProvisorios} registros provisórios{(rankingData.saldoItensInformados??0)>0?' · '+rankingData.saldoItensInformados?.toLocaleString('pt-BR')+' itens de saldo histórico informado':''}.</p>}
      {/* SECTION 1: COMPACT CONTROLS & FILTER BAR */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl px-5 py-3 shadow-md flex flex-wrap items-center justify-between gap-3">
        {/* Period Dropdown Selector */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#E08B2B]" />
            <span className="text-xs font-semibold text-[#D4C3B3]">Período:</span>
            <select
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value as PeriodoFiltro)}
              className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] px-3 py-1.5 text-xs text-[#F7EFE5] font-semibold focus:outline-none focus:border-[#E08B2B] transition-colors cursor-pointer"
            >
              <option value="hoje">Hoje</option>
              <option value="ontem">Ontem</option>
              <option value="ultimos_7_dias">Últimos 7 dias</option>
              <option value="esta_semana">Esta semana</option>
              <option value="este_mes">Este mês</option>
              <option value="personalizado">Personalizado...</option>
            </select>
          </div>

          {periodo === 'personalizado' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={e => setCustomStart(e.target.value)}
                className="px-2.5 py-1 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-[#F7EFE5] text-xs focus:outline-none focus:border-[#E08B2B]"
              />
              <span className="text-[#D4C3B3] text-xs">até</span>
              <input
                type="date"
                value={customEnd}
                onChange={e => setCustomEnd(e.target.value)}
                className="px-2.5 py-1 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-[#F7EFE5] text-xs focus:outline-none focus:border-[#E08B2B]"
              />
            </div>
          )}

          <div className="h-4 w-px bg-[rgba(230,215,195,0.15)] hidden sm:block" />

          {/* Active only toggle */}
          <label className="flex items-center gap-2 text-xs text-[#D4C3B3] hover:text-[#F7EFE5] cursor-pointer select-none transition-colors">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={e => setOnlyActive(e.target.checked)}
              className="rounded-[4px] border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#E08B2B] focus:ring-0 w-3.5 h-3.5 cursor-pointer accent-[#E08B2B]"
            />
            <span>Apenas colaboradores ativos</span>
          </label>
        </div>

        {/* Export Buttons - Clean & Subtle */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={viewMode === 'race'}
            onClick={() => setViewMode(mode => mode === 'race' ? 'table' : 'race')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-semibold transition-colors cursor-pointer shadow-sm ${viewMode === 'race' ? 'mode-btn-active border-transparent' : 'bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border-[rgba(230,215,195,0.15)]'}`}
          >
            {viewMode === 'race' ? <Trophy className="w-3.5 h-3.5" /> : <CarFront className="w-3.5 h-3.5" />}
            <span>{viewMode === 'race' ? 'Voltar à tabela' : 'Corrida dos Separadores'}</span>
          </button>
          <button
            type="button"
            disabled={!rankingData || loading || Boolean(error)}
            onClick={() => exportRanking(items, rankingData?.periodo || 'periodo', 'xlsx')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#2D8A66] border border-[#2D8A66]/40 text-xs font-semibold transition-colors cursor-pointer shadow-sm"
            title="Exportar Ranking com Métricas para Excel"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            disabled={!rankingData || loading || Boolean(error)}
            onClick={() => exportRanking(items, rankingData?.periodo || 'periodo', 'csv')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-xs font-semibold transition-colors cursor-pointer shadow-sm"
            title="Exportar Ranking em CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#D4C3B3]" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* SECTION 2: COMPACT OPERATIONAL INDICATORS BAR (Single Compact Bar) */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 gap-x-6 px-5 py-2.5 bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl text-xs text-[#D4C3B3] shadow-sm">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[#D4C3B3]/80">Colaboradores:</span>
            <span className="font-mono font-bold text-[#F7EFE5]">{rankingData ? items.length : '—'}</span>
          </div>

        </div>

        <div className="text-[11px] text-[#D4C3B3]">
          Média Geral:{' '}
          <strong className="font-mono font-extrabold text-[#E08B2B]">
            {rankingData ? (items.length > 0 ? (rankingData.totalPedidos / items.length).toFixed(1) : '0') : '—'}
          </strong>{' '}
          ped/colab
        </div>
      </div>

      {/* SECTION 3: PRODUCTIVITY & PERFORMANCE TABLE (Streamlined & Grouped) */}
      {viewMode === 'race' ? (
        <RankingRace summary={rankingData} loading={loading} error={error} onSelect={setSelectedColab} />
      ) : (
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl shadow-xl overflow-hidden">
        {/* Table Header Strip */}
        <div className="px-5 py-3.5 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#E08B2B]" />
            <h3 className="text-sm font-bold text-[#F7EFE5]">
              Ranking de Produtividade
            </h3>
          </div>
          <span className="text-xs text-[#D4C3B3] hidden sm:inline">
            Clique na linha para visualizar lançamentos detalhados
          </span>
        </div>

        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 shadow-sm">
              <tr className="border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] text-[#D4C3B3] font-semibold uppercase tracking-wider text-[11px] backdrop-blur-md">
                <th className="py-3 px-4 text-center w-14">#</th>
                <th className="py-3 px-4">Separador</th>
                <th className="py-3 px-4 text-right">Itens</th>
                <th className="py-3 px-4 text-right">Pedidos</th>
                <th className="py-3 px-4 text-center w-40">Desempenho</th>
                <th className="py-3 px-4 text-center w-36">Classificação</th>
                <th className="py-3 px-4 text-center w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(230,215,195,0.08)]">
              {loading && !rankingData ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-4 px-4 text-center"><div className="w-6 h-6 rounded-full bg-[rgba(230,215,195,0.1)] mx-auto" /></td>
                    <td className="py-4 px-4"><div className="h-4 bg-[rgba(230,215,195,0.1)] rounded w-36 mb-1" /><div className="h-3 bg-[rgba(230,215,195,0.06)] rounded w-20" /></td>
                    <td className="py-4 px-4 text-right"><div className="h-4 bg-[rgba(230,215,195,0.1)] rounded w-12 ml-auto" /></td>
                    <td className="py-4 px-4 text-right"><div className="h-4 bg-[rgba(230,215,195,0.1)] rounded w-12 ml-auto" /></td>
                    <td className="py-4 px-4"><div className="h-2.5 bg-[rgba(230,215,195,0.1)] rounded-full w-full" /></td>
                    <td className="py-4 px-4 text-center"><div className="h-5 bg-[rgba(230,215,195,0.1)] rounded-full w-20 mx-auto" /></td>
                    <td className="py-4 px-4"></td>
                  </tr>
                ))
              ) : error && !rankingData ? (
                <tr><td colSpan={7} className="py-8 px-4 text-center">Não foi possível carregar o ranking. Use “Tentar novamente”.</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#D4C3B3]">
                    <Trophy className="w-8 h-8 mx-auto text-[#D4C3B3]/40 mb-2" />
                    <p className="font-semibold text-[#F7EFE5]">Nenhum dado para o período selecionado</p>
                    <p className="text-xs text-[#D4C3B3] mt-0.5">
                      Altere o filtro de período ou realize novos lançamentos.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((row) => {
                  const scorePercent = (row.score * 100).toFixed(1);
                  return (
                    <tr
                      key={row.separador_id}
                      onClick={() => setSelectedColab(row)}
                      className="hover:bg-[#2C1A2C] cursor-pointer transition-colors group"
                    >
                      {/* Posição - Clean and executive */}
                      <td className="py-3.5 px-4 text-center font-mono">
                        {row.posicao === 1 ? (
                          <span className="w-6 h-6 rounded-[6px] bg-[#E08B2B] text-[#140C14] font-black inline-flex items-center justify-center text-xs shadow-sm">
                            1
                          </span>
                        ) : row.posicao === 2 ? (
                          <span className="w-6 h-6 rounded-[6px] bg-[#2C1A2C] text-[#F7EFE5] border border-[rgba(230,215,195,0.3)] font-bold inline-flex items-center justify-center text-xs">
                            2
                          </span>
                        ) : row.posicao === 3 ? (
                          <span className="w-6 h-6 rounded-[6px] bg-[#2C1A2C] text-[#D4C3B3] border border-[rgba(230,215,195,0.2)] font-bold inline-flex items-center justify-center text-xs">
                            3
                          </span>
                        ) : (
                          <span className="text-[#D4C3B3] font-semibold text-xs">
                            {row.posicao}
                          </span>
                        )}
                      </td>

                      {/* Separador + Status & Caixas agrupados */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-[#F7EFE5] group-hover:text-[#E08B2B] transition-colors">
                            {row.separador_nome}
                          </span>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#D4C3B3]">
                            <span className="flex items-center gap-1">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  row.ativo ? 'bg-[#2D8A66]' : 'bg-[#D4C3B3]/40'
                                }`}
                              />
                              {row.ativo ? 'Ativo' : 'Inativo'}
                            </span>
                            <span>•</span>
                            <span className="font-mono">{row.total_caixas} cx</span>
                          </div>
                        </div>
                      </td>

                      {/* Itens + Normalização */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <span className="font-bold text-[#F7EFE5] block">
                          {row.total_itens.toLocaleString('pt-BR')}
                        </span>
                        <span className="text-[10px] text-[#D4C3B3] font-sans">
                          {(row.itens_normalizados * 100).toFixed(0)}% do máx
                        </span>
                      </td>

                      {/* Pedidos + Média de itens por pedido agrupada */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <span className="font-bold text-[#F7EFE5] block">
                          {row.total_pedidos.toLocaleString('pt-BR')}
                        </span>
                        <span className="text-[10px] text-[#D4C3B3] font-sans">
                          {row.itens_por_pedido} it/ped
                        </span>
                      </td>

                      {/* Desempenho Porcentagem + Barra elegante */}
                      <td className="py-3.5 px-4">
                        <div className="w-32 mx-auto">
                          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                            <span className="font-bold text-[#F7EFE5]">{scorePercent}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#1A0E1A] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                                row.classificacao
                              )}`}
                              style={{ width: `${Math.min(100, Math.max(0, row.score * 100))}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Classificação - Clean neutral badge */}
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-[6px] text-[11px] border inline-block whitespace-nowrap ${getClassBadge(
                            row.classificacao
                          )}`}
                        >
                          {row.classificacao}
                        </span>
                      </td>

                      {/* Ação */}
                      <td className="py-3.5 px-4 text-center text-[#D4C3B3] group-hover:text-[#E08B2B] transition-colors">
                        <ChevronRight className="w-4 h-4 mx-auto" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      )}
      {/* MODAL: COLLABORATOR LAUNCH HISTORY (Clean Executive Theme) */}
      {selectedColab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-2xl shadow-2xl p-6 text-[#F7EFE5] max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between pb-4 border-b border-[rgba(230,215,195,0.15)]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-[6px] bg-[#E08B2B] text-[#140C14] font-black flex items-center justify-center text-xs">
                    {selectedColab.posicao}
                  </span>
                  <h3 className="text-base font-bold text-[#F7EFE5]">
                    {selectedColab.separador_nome}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-[6px] text-xs border ${getClassBadge(
                      selectedColab.classificacao
                    )}`}
                  >
                    {selectedColab.classificacao}
                  </span>
                </div>
                <p className="text-xs text-[#D4C3B3] mt-1">
                  Desempenho:{' '}
                  <strong className="text-[#E08B2B] font-mono font-bold">
                    {(selectedColab.score * 100).toFixed(1)}%
                  </strong>{' '}
                  • {selectedColab.total_itens} itens em {selectedColab.total_pedidos} pedidos ({selectedColab.total_caixas} caixas)
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedColab(null)}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] rounded cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Breakdown Cards */}
            <div className="grid grid-cols-3 gap-3 my-4">
              <div className="p-3 rounded-[6px] bg-[#1D101D] border border-[rgba(230,215,195,0.15)]">
                <span className="text-[10px] text-[#D4C3B3] block uppercase font-semibold">Itens (Peso 50%)</span>
                <div className="text-base font-bold font-mono text-[#F7EFE5] mt-0.5">
                  {selectedColab.total_itens.toLocaleString('pt-BR')}
                </div>
                <span className="text-[10px] text-[#D4C3B3]/80 font-mono">
                  {(selectedColab.itens_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>

              <div className="p-3 rounded-[6px] bg-[#1D101D] border border-[rgba(230,215,195,0.15)]">
                <span className="text-[10px] text-[#D4C3B3] block uppercase font-semibold">Pedidos (Peso 30%)</span>
                <div className="text-base font-bold font-mono text-[#F7EFE5] mt-0.5">
                  {selectedColab.total_pedidos.toLocaleString('pt-BR')}
                </div>
                <span className="text-[10px] text-[#D4C3B3]/80 font-mono">
                  {(selectedColab.pedidos_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>

              <div className="p-3 rounded-[6px] bg-[#1D101D] border border-[rgba(230,215,195,0.15)]">
                <span className="text-[10px] text-[#D4C3B3] block uppercase font-semibold">Itens/Ped (Peso 20%)</span>
                <div className="text-base font-bold font-mono text-[#F7EFE5] mt-0.5">
                  {selectedColab.itens_por_pedido}
                </div>
                <span className="text-[10px] text-[#D4C3B3]/80 font-mono">
                  {(selectedColab.itens_por_pedido_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>
            </div>

            {/* Launches List */}
            <div className="flex-1 overflow-y-auto pr-1">
              <h4 className="text-xs font-semibold text-[#D4C3B3] uppercase tracking-wider mb-2">
                Caixas Lançadas no Período ({selectedColabLaunches.length})
              </h4>

              {selectedColab.saldoInformado && <p className="text-xs text-[#D4C3B3] pb-2">Saldo de produção de 09/12: {selectedColab.saldoInformado.pedidos} pedidos, {selectedColab.saldoInformado.itens} itens e {selectedColab.saldoInformado.caixas} caixas sem detalhamento individual neste relatório. Os lançamentos abaixo são somente os registros existentes.</p>}
              {selectedColabLaunches.length === 0 ? (
                <p className="text-xs text-[#D4C3B3] py-4 text-center">
                  Nenhum lançamento no período filtrado.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedColabLaunches.map(l => (
                    <div
                      key={l.id}
                      className="p-2.5 rounded-[6px] bg-[#1D101D] border border-[rgba(230,215,195,0.15)] flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-bold text-[#E08B2B] px-2 py-0.5 bg-[#1A0E1A] rounded-[4px] border border-[rgba(230,215,195,0.2)]">
                          {l.caixa}
                        </span>
                        <div>
                          <span className="font-mono text-[#F7EFE5]">{l.pedido}</span>
                          <span className="text-[rgba(230,215,195,0.3)] mx-1.5">•</span>
                          <span className="text-[#F7EFE5] font-mono font-medium">{l.itens} itens</span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-[#D4C3B3] text-[11px] block">
                          {formatDateTimeSP(l.data)}
                        </span>
                        <span className="text-[10px] text-[#D4C3B3]/80">Por {l.autor}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[rgba(230,215,195,0.15)] text-right mt-3">
              <button
                type="button"
                onClick={() => setSelectedColab(null)}
                className="px-4 py-2 bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold rounded-[6px] cursor-pointer transition-colors border border-[rgba(230,215,195,0.15)]"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

