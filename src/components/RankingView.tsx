import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  Trophy,
  Filter,
  FileSpreadsheet,
  Download,
  ChevronRight,
  Boxes,
  User,
  X,
  Clock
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

  // Helper for status badge color
  const getClassBadge = (classificacao: RankingItem['classificacao']) => {
    switch (classificacao) {
      case 'Alta Performance':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'Dentro do Esperado':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'Abaixo do Esperado':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
    }
  };

  const getProgressBarColor = (classificacao: RankingItem['classificacao']) => {
    switch (classificacao) {
      case 'Alta Performance':
        return 'bg-emerald-500';
      case 'Dentro do Esperado':
        return 'bg-amber-500';
      case 'Abaixo do Esperado':
        return 'bg-rose-500';
    }
  };

  // Get collaborator's launched boxes in the period
  const selectedColabLaunches: Lancamento[] = (selectedColab && Array.isArray(selectedColab.lancamentos_ids))
    ? lancamentos.filter(l => l && selectedColab.lancamentos_ids.includes(l.id))
    : [];

  return (
    <div className="space-y-6">
      {/* SECTION 1: CONTROLS & FILTER BAR */}
      <div className="bg-[#161c28] border border-slate-700/80 rounded-xl p-4 shadow-xl flex flex-wrap items-center justify-between gap-4">
        {/* Period Filter Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-amber-400" />
            Período:
          </span>

          <button
            onClick={() => setPeriodo('hoje')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              periodo === 'hoje'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Hoje
          </button>

          <button
            onClick={() => setPeriodo('ontem')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              periodo === 'ontem'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Ontem
          </button>

          <button
            onClick={() => setPeriodo('ultimos_7_dias')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              periodo === 'ultimos_7_dias'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Últimos 7 dias
          </button>

          <button
            onClick={() => setPeriodo('esta_semana')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              periodo === 'esta_semana'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Esta Semana
          </button>

          <button
            onClick={() => setPeriodo('este_mes')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              periodo === 'este_mes'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Este Mês
          </button>

          <button
            onClick={() => setPeriodo('personalizado')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              periodo === 'personalizado'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Personalizado
          </button>

          {periodo === 'personalizado' && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={e => setCustomStart(e.target.value)}
                className="px-2 py-1 bg-slate-900 border border-slate-700 rounded text-slate-200"
              />
              <span className="text-slate-500">até</span>
              <input
                type="date"
                value={customEnd}
                onChange={e => setCustomEnd(e.target.value)}
                className="px-2 py-1 bg-slate-900 border border-slate-700 rounded text-slate-200"
              />
            </div>
          )}

          {/* Active only toggle */}
          <label className="flex items-center gap-2 text-xs text-slate-300 ml-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={e => setOnlyActive(e.target.checked)}
              className="rounded border-slate-700 text-amber-500 focus:ring-amber-500"
            />
            <span>Apenas Colaboradores Ativos</span>
          </label>
        </div>

        {/* Export Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => exportRanking(items, rankingData?.periodo || 'periodo', 'xlsx')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition-colors cursor-pointer"
            title="Exportar Ranking com Métricas para Excel"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel (.xlsx)</span>
          </button>

          <button
            onClick={() => exportRanking(items, rankingData?.periodo || 'periodo', 'csv')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            title="Exportar Ranking em CSV"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* SECTION: SUMMARY QUICK METRICS BAR */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#161c28] border border-slate-800 rounded-xl p-3 shadow-md">
          <span className="text-[11px] text-slate-400 block font-medium">Colaboradores Listados:</span>
          <span className="text-lg font-bold text-slate-100 font-mono">{items.length}</span>
        </div>
        <div className="bg-[#161c28] border border-slate-800 rounded-xl p-3 shadow-md">
          <span className="text-[11px] text-slate-400 block font-medium">Volume Total de Itens:</span>
          <span className="text-lg font-bold text-amber-400 font-mono">{rankingData?.totalItens || 0}</span>
        </div>
        <div className="bg-[#161c28] border border-slate-800 rounded-xl p-3 shadow-md">
          <span className="text-[11px] text-slate-400 block font-medium">Total de Pedidos no Período:</span>
          <span className="text-lg font-bold text-emerald-400 font-mono">{rankingData?.totalPedidos || 0}</span>
        </div>
        <div className="bg-[#161c28] border border-slate-800 rounded-xl p-3 shadow-md">
          <span className="text-[11px] text-slate-400 block font-medium">Total de Caixas Bipadas:</span>
          <span className="text-lg font-bold text-sky-400 font-mono">{rankingData?.totalCaixas || 0}</span>
        </div>
      </div>

      {/* SECTION: FULL PRODUCTIVITY & PERFORMANCE TABLE */}
      <div className="bg-[#161c28] border border-slate-700/80 rounded-xl shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 bg-[#121620] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-slate-100">
              Ranking de Desempenho e Produtividade ({items.length} Colaboradores)
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            Clique na linha para ver os lançamentos detalhados
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#10141d] text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 text-center">Pos</th>
                <th className="py-3 px-4">Separador</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">
                  Total Itens
                  <span className="block text-[9px] text-slate-500 font-normal">Atingimento (50%)</span>
                </th>
                <th className="py-3 px-4 text-right">
                  Pedidos
                  <span className="block text-[9px] text-slate-500 font-normal">Atingimento (30%)</span>
                </th>
                <th className="py-3 px-4 text-right">Caixas</th>
                <th className="py-3 px-4 text-right">
                  Itens/Ped
                  <span className="block text-[9px] text-slate-500 font-normal">Atingimento (20%)</span>
                </th>
                <th className="py-3 px-4 text-center">Desempenho Geral (%)</th>
                <th className="py-3 px-4">Classificação</th>
                <th className="py-3 px-4 text-center">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500">
                    <Trophy className="w-8 h-8 mx-auto text-slate-600 mb-2" />
                    <p className="font-semibold text-slate-400">Nenhum dado para o período selecionado</p>
                    <p className="text-xs text-slate-500 mt-0.5">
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
                      className="hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      {/* Pos */}
                      <td className="py-3 px-4 text-center font-mono">
                        {row.posicao === 1 ? (
                          <span className="w-6 h-6 rounded-full bg-amber-500 text-slate-950 font-bold inline-flex items-center justify-center text-xs shadow-sm">
                            1º
                          </span>
                        ) : row.posicao === 2 ? (
                          <span className="w-6 h-6 rounded-full bg-slate-600 text-slate-100 font-bold inline-flex items-center justify-center text-xs">
                            2º
                          </span>
                        ) : row.posicao === 3 ? (
                          <span className="w-6 h-6 rounded-full bg-amber-900 text-amber-300 font-bold inline-flex items-center justify-center text-xs">
                            3º
                          </span>
                        ) : (
                          <span className="text-slate-400 font-semibold">{row.posicao}º</span>
                        )}
                      </td>

                      {/* Nome */}
                      <td className="py-3 px-4 font-semibold text-slate-100">
                        {row.separador_nome}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.ativo
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                              : 'bg-slate-800 text-slate-500 border border-slate-700'
                          }`}
                        >
                          {row.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>

                      {/* Itens */}
                      <td className="py-3 px-4 text-right font-mono">
                        <span className="font-bold text-slate-100">{row.total_itens}</span>
                        <span className="text-[10px] text-slate-500 block">
                          {(row.itens_normalizados * 100).toFixed(0)}% do máx
                        </span>
                      </td>

                      {/* Pedidos */}
                      <td className="py-3 px-4 text-right font-mono">
                        <span className="font-bold text-slate-100">{row.total_pedidos}</span>
                        <span className="text-[10px] text-slate-500 block">
                          {(row.pedidos_normalizados * 100).toFixed(0)}% do máx
                        </span>
                      </td>

                      {/* Caixas */}
                      <td className="py-3 px-4 text-right font-mono text-slate-300">
                        {row.total_caixas}
                      </td>

                      {/* Itens/Pedido */}
                      <td className="py-3 px-4 text-right font-mono">
                        <span className="text-slate-200">{row.itens_por_pedido}</span>
                        <span className="text-[10px] text-slate-500 block">
                          {(row.itens_por_pedido_normalizados * 100).toFixed(0)}% do máx
                        </span>
                      </td>

                      {/* Desempenho Porcentagem */}
                      <td className="py-3 px-4">
                        <div className="w-36 mx-auto">
                          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                            <span className="font-bold text-slate-100">{scorePercent}%</span>
                            <span className="text-[10px] text-slate-400">Aproveitamento</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${getProgressBarColor(
                                row.classificacao
                              )}`}
                              style={{ width: `${Math.min(100, Math.max(0, row.score * 100))}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Classificação */}
                      <td className="py-3 px-4">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border inline-block whitespace-nowrap ${getClassBadge(
                            row.classificacao
                          )}`}
                        >
                          {row.classificacao}
                        </span>
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-center text-slate-400">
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

      {/* MODAL / DRAWER: COLLABORATOR LAUNCH HISTORY */}
      {selectedColab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#181e2a] border border-slate-700 rounded-xl w-full max-w-2xl shadow-2xl p-6 text-slate-100 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between pb-4 border-b border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center text-xs">
                    {selectedColab.posicao}º
                  </span>
                  <h3 className="text-lg font-bold text-slate-100">
                    {selectedColab.separador_nome}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${getClassBadge(
                      selectedColab.classificacao
                    )}`}
                  >
                    {selectedColab.classificacao}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Desempenho:{' '}
                  <strong className="text-amber-400 font-mono font-bold text-sm">
                    {(selectedColab.score * 100).toFixed(1)}%
                  </strong>{' '}
                  • {selectedColab.total_itens} itens em {selectedColab.total_pedidos} pedidos ({selectedColab.total_caixas} caixas)
                </p>
              </div>

              <button
                onClick={() => setSelectedColab(null)}
                className="p-1 text-slate-400 hover:text-slate-200 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Breakdown Cards */}
            <div className="grid grid-cols-3 gap-3 my-4">
              <div className="p-3 rounded-lg bg-[#121620] border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">Total Itens (Peso 50%)</span>
                <div className="text-lg font-bold font-mono text-emerald-400 mt-0.5">
                  {selectedColab.total_itens}
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {(selectedColab.itens_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>

              <div className="p-3 rounded-lg bg-[#121620] border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">Pedidos (Peso 30%)</span>
                <div className="text-lg font-bold font-mono text-sky-400 mt-0.5">
                  {selectedColab.total_pedidos}
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {(selectedColab.pedidos_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>

              <div className="p-3 rounded-lg bg-[#121620] border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">Itens/Ped (Peso 20%)</span>
                <div className="text-lg font-bold font-mono text-amber-400 mt-0.5">
                  {selectedColab.itens_por_pedido}
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {(selectedColab.itens_por_pedido_normalizados * 100).toFixed(0)}% do máx
                </span>
              </div>
            </div>

            {/* Launches List */}
            <div className="flex-1 overflow-y-auto pr-1">
              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
                Caixas Lançadas no Período ({selectedColabLaunches.length})
              </h4>

              {selectedColabLaunches.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Nenhum lançamento no período filtrado.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedColabLaunches.map(l => (
                    <div
                      key={l.id}
                      className="p-2.5 rounded-lg bg-[#121620] border border-slate-800 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-bold text-amber-400 px-2 py-0.5 bg-slate-900 rounded border border-slate-700">
                          {l.caixa}
                        </span>
                        <div>
                          <span className="font-mono text-slate-300">{l.pedido}</span>
                          <span className="text-slate-500 mx-1.5">•</span>
                          <span className="text-emerald-400 font-bold font-mono">{l.itens} itens</span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-slate-400 text-[11px] block">
                          {formatDateTimeSP(l.data)}
                        </span>
                        <span className="text-[10px] text-slate-500">Por {l.autor}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-800 text-right mt-3">
              <button
                onClick={() => setSelectedColab(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg"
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
