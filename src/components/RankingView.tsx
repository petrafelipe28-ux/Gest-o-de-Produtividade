import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  Trophy,
  Filter,
  FileSpreadsheet,
  Download,
  ChevronRight,
  X
} from 'lucide-react';
import { RankingSummary, RankingItem, PeriodoFiltro, Lancamento } from '../types';
import { formatDateTimeSP } from '../utils/dateUtils';
import { exportRanking } from '../utils/exportUtils';

export const RankingView: React.FC = () => {
  const { getRanking, lancamentos } = useApp();

  const [periodo, setPeriodo] = useState<PeriodoFiltro>('hoje');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);

  const [rankingData, setRankingData] = useState<RankingSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Selected collaborator for detail modal
  const [selectedColab, setSelectedColab] = useState<RankingItem | null>(null);

  const fetchRanking = async () => {
    setLoading(true);
    try {
      const summary = await getRanking(periodo, customStart, customEnd, onlyActive);
      setRankingData(summary);
    } catch (err) {
      console.error('Error fetching ranking:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRanking();
  }, [periodo, customStart, customEnd, onlyActive, lancamentos]);

  const items = rankingData?.items || [];

  // Helper for status badge color - Discreet & Executive
  const getClassBadge = (classificacao: RankingItem['classificacao']) => {
    switch (classificacao) {
      case 'Alta Performance':
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'Dentro do Esperado':
        return 'bg-zinc-800 text-zinc-300 border-zinc-700/60';
      case 'Abaixo do Esperado':
        return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
    }
  };

  const getProgressBarColor = (classificacao: RankingItem['classificacao']) => {
    switch (classificacao) {
      case 'Alta Performance':
        return 'bg-emerald-500';
      case 'Dentro do Esperado':
        return 'bg-zinc-400';
      case 'Abaixo do Esperado':
        return 'bg-rose-500';
    }
  };

  // Get collaborator's launched boxes in the period
  const selectedColabLaunches: Lancamento[] = (selectedColab && Array.isArray(selectedColab.lancamentos_ids))
    ? lancamentos.filter(l => l && selectedColab.lancamentos_ids.includes(l.id))
    : [];

  return (
    <div className="space-y-4">
      {/* SECTION 1: COMPACT CONTROLS & FILTER BAR */}
      <div className="bg-[#141416] border border-zinc-800/90 rounded-xl px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        {/* Period Dropdown Selector */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-zinc-400" />
            <span className="text-xs font-medium text-zinc-400">Período:</span>
            <select
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value as PeriodoFiltro)}
              className="bg-[#1c1d21] border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 font-medium focus:outline-none focus:border-zinc-500 transition-colors cursor-pointer"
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
                className="px-2 py-1 bg-[#1c1d21] border border-zinc-700/80 rounded-lg text-zinc-200 text-xs focus:outline-none"
              />
              <span className="text-zinc-500 text-xs">até</span>
              <input
                type="date"
                value={customEnd}
                onChange={e => setCustomEnd(e.target.value)}
                className="px-2 py-1 bg-[#1c1d21] border border-zinc-700/80 rounded-lg text-zinc-200 text-xs focus:outline-none"
              />
            </div>
          )}

          <div className="h-4 w-px bg-zinc-800 hidden sm:block" />

          {/* Active only toggle */}
          <label className="flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer select-none transition-colors">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={e => setOnlyActive(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
            />
            <span>Apenas colaboradores ativos</span>
          </label>
        </div>

        {/* Export Buttons - Clean & Subtle */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportRanking(items, rankingData?.periodo || 'periodo', 'xlsx')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 border border-zinc-700/60 text-xs font-medium transition-colors cursor-pointer"
            title="Exportar Ranking com Métricas para Excel"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={() => exportRanking(items, rankingData?.periodo || 'periodo', 'csv')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 border border-zinc-700/60 text-xs font-medium transition-colors cursor-pointer"
            title="Exportar Ranking em CSV"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* SECTION 2: COMPACT OPERATIONAL INDICATORS BAR (Replaces 4 Cards) */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 gap-x-6 px-4 py-2.5 bg-[#141416] border border-zinc-800/80 rounded-xl text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">Colaboradores:</span>
            <span className="font-mono font-bold text-zinc-200">{items.length}</span>
          </div>

          <span className="text-zinc-800 select-none hidden sm:inline">|</span>

          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">Total de Itens:</span>
            <span className="font-mono font-bold text-zinc-200">
              {(rankingData?.totalItens || 0).toLocaleString('pt-BR')}
            </span>
          </div>

          <span className="text-zinc-800 select-none hidden sm:inline">|</span>

          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">Total de Pedidos:</span>
            <span className="font-mono font-bold text-zinc-200">
              {(rankingData?.totalPedidos || 0).toLocaleString('pt-BR')}
            </span>
          </div>

          <span className="text-zinc-800 select-none hidden sm:inline">|</span>

          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">Total de Caixas:</span>
            <span className="font-mono font-bold text-zinc-200">
              {(rankingData?.totalCaixas || 0).toLocaleString('pt-BR')}
            </span>
          </div>
        </div>

        <div className="text-[11px] text-zinc-500">
          Média:{' '}
          <span className="font-mono font-bold text-zinc-300">
            {rankingData?.totalPedidos && items.length > 0
              ? (rankingData.totalPedidos / items.length).toFixed(1)
              : '0'}
          </span>{' '}
          ped/colab
        </div>
      </div>

      {/* SECTION 3: PRODUCTIVITY & PERFORMANCE TABLE (Streamlined & Grouped) */}
      <div className="bg-[#141416] border border-zinc-800/90 rounded-xl shadow-sm overflow-hidden">
        {/* Table Header Strip */}
        <div className="px-5 py-3.5 border-b border-zinc-800/80 bg-[#101012] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              Ranking de Produtividade
            </h3>
          </div>
          <span className="text-xs text-zinc-500 hidden sm:inline">
            Clique na linha para ver os lançamentos detalhados
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800/90 bg-[#0e0e10] text-zinc-400 font-medium uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 text-center w-14">#</th>
                <th className="py-3 px-4">Separador</th>
                <th className="py-3 px-4 text-right">Itens</th>
                <th className="py-3 px-4 text-right">Pedidos</th>
                <th className="py-3 px-4 text-center w-40">Desempenho</th>
                <th className="py-3 px-4 text-center w-36">Classificação</th>
                <th className="py-3 px-4 text-center w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-zinc-500">
                    <p className="text-xs font-medium">Carregando dados do ranking...</p>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-zinc-500">
                    <Trophy className="w-8 h-8 mx-auto text-zinc-600 mb-2 opacity-50" />
                    <p className="font-semibold text-zinc-300">Nenhum dado para o período selecionado</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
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
                      className="hover:bg-zinc-800/40 cursor-pointer transition-colors group"
                    >
                      {/* Posição - Clean and executive */}
                      <td className="py-3.5 px-4 text-center font-mono">
                        {row.posicao === 1 ? (
                          <span className="w-6 h-6 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold inline-flex items-center justify-center text-xs">
                            1
                          </span>
                        ) : row.posicao === 2 ? (
                          <span className="w-6 h-6 rounded-md bg-zinc-800 text-zinc-200 border border-zinc-700 font-semibold inline-flex items-center justify-center text-xs">
                            2
                          </span>
                        ) : row.posicao === 3 ? (
                          <span className="w-6 h-6 rounded-md bg-zinc-800 text-zinc-300 border border-zinc-700/60 font-semibold inline-flex items-center justify-center text-xs">
                            3
                          </span>
                        ) : (
                          <span className="text-zinc-500 font-semibold text-xs">
                            {row.posicao}
                          </span>
                        )}
                      </td>

                      {/* Separador + Status & Caixas agrupados */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-semibold text-zinc-100 group-hover:text-amber-400 transition-colors">
                            {row.separador_nome}
                          </span>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-zinc-500">
                            <span className="flex items-center gap-1">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  row.ativo ? 'bg-emerald-500' : 'bg-zinc-600'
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
                        <span className="font-bold text-zinc-100 block">
                          {row.total_itens.toLocaleString('pt-BR')}
                        </span>
                        <span className="text-[10px] text-zinc-500 font-sans">
                          {(row.itens_normalizados * 100).toFixed(0)}% do máx
                        </span>
                      </td>

                      {/* Pedidos + Média de itens por pedido agrupada */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <span className="font-bold text-zinc-100 block">
                          {row.total_pedidos.toLocaleString('pt-BR')}
                        </span>
                        <span className="text-[10px] text-zinc-500 font-sans">
                          {row.itens_por_pedido} it/ped
                        </span>
                      </td>

                      {/* Desempenho Porcentagem + Barra elegante */}
                      <td className="py-3.5 px-4">
                        <div className="w-32 mx-auto">
                          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                            <span className="font-bold text-zinc-200">{scorePercent}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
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
                          className={`px-2.5 py-0.5 rounded-md text-[11px] font-medium border inline-block whitespace-nowrap ${getClassBadge(
                            row.classificacao
                          )}`}
                        >
                          {row.classificacao}
                        </span>
                      </td>

                      {/* Ação */}
                      <td className="py-3.5 px-4 text-center text-zinc-500 group-hover:text-zinc-300 transition-colors">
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

      {/* MODAL: COLLABORATOR LAUNCH HISTORY (Clean Executive Theme) */}
      {selectedColab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#141416] border border-zinc-800 rounded-xl w-full max-w-2xl shadow-2xl p-6 text-zinc-100 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between pb-4 border-b border-zinc-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold flex items-center justify-center text-xs">
                    {selectedColab.posicao}
                  </span>
                  <h3 className="text-base font-bold text-zinc-100">
                    {selectedColab.separador_nome}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-medium border ${getClassBadge(
                      selectedColab.classificacao
                    )}`}
                  >
                    {selectedColab.classificacao}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Desempenho:{' '}
                  <strong className="text-zinc-200 font-mono font-bold">
                    {(selectedColab.score * 100).toFixed(1)}%
                  </strong>{' '}
                  • {selectedColab.total_itens} itens em {selectedColab.total_pedidos} pedidos ({selectedColab.total_caixas} caixas)
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedColab(null)}
                className="p-1 text-zinc-400 hover:text-zinc-200 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Breakdown Cards */}
            <div className="grid grid-cols-3 gap-3 my-4">
              <div className="p-3 rounded-lg bg-[#18181b] border border-zinc-800">
                <span className="text-[10px] text-zinc-500 block uppercase font-medium">Itens (Peso 50%)</span>
                <div className="text-base font-bold font-mono text-zinc-200 mt-0.5">
                  {selectedColab.total_itens.toLocaleString('pt-BR')}
                </div>
                <span className="text-[10px] text-zinc-500 font-mono">
                  {(selectedColab.itens_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>

              <div className="p-3 rounded-lg bg-[#18181b] border border-zinc-800">
                <span className="text-[10px] text-zinc-500 block uppercase font-medium">Pedidos (Peso 30%)</span>
                <div className="text-base font-bold font-mono text-zinc-200 mt-0.5">
                  {selectedColab.total_pedidos.toLocaleString('pt-BR')}
                </div>
                <span className="text-[10px] text-zinc-500 font-mono">
                  {(selectedColab.pedidos_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>

              <div className="p-3 rounded-lg bg-[#18181b] border border-zinc-800">
                <span className="text-[10px] text-zinc-500 block uppercase font-medium">Itens/Ped (Peso 20%)</span>
                <div className="text-base font-bold font-mono text-zinc-200 mt-0.5">
                  {selectedColab.itens_por_pedido}
                </div>
                <span className="text-[10px] text-zinc-500 font-mono">
                  {(selectedColab.itens_por_pedido_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>
            </div>

            {/* Launches List */}
            <div className="flex-1 overflow-y-auto pr-1">
              <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">
                Caixas Lançadas no Período ({selectedColabLaunches.length})
              </h4>

              {selectedColabLaunches.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  Nenhum lançamento no período filtrado.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedColabLaunches.map(l => (
                    <div
                      key={l.id}
                      className="p-2.5 rounded-lg bg-[#18181b] border border-zinc-800/80 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-bold text-amber-400 px-2 py-0.5 bg-zinc-900 rounded border border-zinc-700">
                          {l.caixa}
                        </span>
                        <div>
                          <span className="font-mono text-zinc-300">{l.pedido}</span>
                          <span className="text-zinc-600 mx-1.5">•</span>
                          <span className="text-zinc-300 font-mono font-medium">{l.itens} itens</span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-zinc-400 text-[11px] block">
                          {formatDateTimeSP(l.data)}
                        </span>
                        <span className="text-[10px] text-zinc-500">Por {l.autor}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-zinc-800 text-right mt-3">
              <button
                type="button"
                onClick={() => setSelectedColab(null)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg cursor-pointer transition-colors"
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
