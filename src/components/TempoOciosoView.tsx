import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import {
  TipoTempoOcioso,
  TempoOcioso,
  MetricasProdutividadeOperador,
  PeriodoHistoricoBipes,
  RelatorioHistoricoBipesResponse,
  ResumoHistoricoBipesSeparador,
  DetalheIntervaloBipe
} from '../types';
import {
  Clock,
  Coffee,
  Utensils,
  Play,
  CheckCircle2,
  Filter,
  Plus,
  Trash2,
  Edit2,
  Search,
  Download,
  Calendar,
  Users,
  Timer,
  Info,
  Activity,
  PackageSearch,
  Wrench,
  HelpCircle,
  History,
  Lock,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  BarChart2,
  Layers,
  RefreshCw,
  PowerOff,
  RotateCcw,
  FileText
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { TempoOciosoModals } from './TempoOciosoModals';
import { AdminPromptModal } from './AdminPromptModal';
import { ZerarMetricasModal } from './ZerarMetricasModal';
import { ExcluirMetricasAntigasModal } from './ExcluirMetricasAntigasModal';
import { getHierarchyLevel, isMasterOrAdmin } from '../utils/hierarchy';
import {
  formatTimeSP,
  formatDateSP,
  getSaoPauloNow,
  parseSaoPauloDateTime,
  formatMinutosOciosos,
  formatRelativeSP,
  formatNormalName,
  formatDurationStandard,
  getPeriodoHistoricoBipesDates,
  calcularDescontoAlmocoMs,
  calcularStatusOperadorAoVivo,
  calcularIntervaloComPausas,
  parseHoraToMs
} from '../utils/dateUtils';

export const TIPOS_PAUSA: {
  tipo: TipoTempoOcioso;
  label: string;
  icon: any;
  color: string;
  bg: string;
  border: string;
  toleranciaMinutos: number;
}[] = [
  { tipo: 'Almoço', label: 'Almoço / Refeição', icon: Utensils, color: 'text-[#E08B2B]', bg: 'bg-[#E08B2B]/15', border: 'border-[#E08B2B]/30', toleranciaMinutos: 60 },
  { tipo: 'Café / Lanche', label: 'Café / Lanche', icon: Coffee, color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/30', toleranciaMinutos: 15 },
  { tipo: 'Banheiro / Higiene', label: 'Banheiro / Higiene', icon: Clock, color: 'text-sky-400', bg: 'bg-sky-500/15', border: 'border-sky-500/30', toleranciaMinutos: 10 },
  { tipo: 'Reunião / DDS / Treinamento', label: 'Reunião / DDS', icon: Users, color: 'text-indigo-400', bg: 'bg-indigo-500/15', border: 'border-indigo-500/30', toleranciaMinutos: 30 },
  { tipo: 'Ambulatório / Saúde', label: 'Ambulatório', icon: Activity, color: 'text-rose-400', bg: 'bg-rose-500/15', border: 'border-rose-500/30', toleranciaMinutos: 20 },
  { tipo: 'Troca de Pallet / Limpeza', label: 'Pallet / Limpeza', icon: Activity, color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/30', toleranciaMinutos: 15 },
  { tipo: 'Aguardando Abastecimento', label: 'Abastecimento', icon: PackageSearch, color: 'text-amber-400', bg: 'bg-amber-500/15', border: 'border-amber-500/30', toleranciaMinutos: 15 },
  { tipo: 'Manutenção / Equipamento', label: 'Manutenção', icon: Wrench, color: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/30', toleranciaMinutos: 15 },
  { tipo: 'Outros', label: 'Outros Motivos', icon: HelpCircle, color: 'text-[#D4C3B3]', bg: 'bg-[#2E1C2E]', border: 'border-[rgba(230,215,195,0.2)]', toleranciaMinutos: 10 }
];

export const getToleranciaMinutos = (tipo: string): number => {
  const item = TIPOS_PAUSA.find(p => p.tipo === tipo);
  return item?.toleranciaMinutos ?? 10;
};

// Helper para calcular a ociosidade efetiva:
// Se a pausa estiver dentro da tolerância permitida (Almoço 60m, Café 15m, Banheiro 10m, etc.), NÃO CONTA OCIOSIDADE (0 min).
// Se ultrapassar a tolerância, APENAS O EXCEDENTE conta como tempo ocioso!
export const getMinutosOciososEfetivos = (t: TempoOcioso): number => {
  const duracao = t.duracao_minutos || 0;
  const tolerancia = getToleranciaMinutos(t.tipo);
  if (duracao <= tolerancia) {
    return 0;
  }
  return duracao - tolerancia;
};

export const formatDurationFriendly = (minutes: number | undefined | null): string => {
  if (minutes === undefined || minutes === null || isNaN(minutes)) return 'Calculando...';
  const totalM = Math.max(0, Math.round(minutes));
  if (totalM === 0) return '0 min';
  if (totalM === 1) return '1 min';
  if (totalM < 60) return `${totalM} min`;

  const h = Math.floor(totalM / 60);
  const m = totalM % 60;
  if (m === 0) {
    return `${h}h (${totalM} min)`;
  }
  return `${h}h ${m}m (${totalM} min)`;
};

export const formatTimeDisplay = (timeStr?: string): string => {
  if (!timeStr) return '—';
  const clean = timeStr.trim();
  // Se for ISO string ou timestamp com data (ex: 2026-10-09T17:52:38.000Z ou com hífen/T)
  if (clean.includes('T') || clean.includes('-')) {
    const formatted = formatTimeSP(clean);
    return formatted === '-' ? '—' : formatted;
  }
  const parts = clean.split(':');
  if (parts.length === 2) {
    return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:00`;
  }
  if (parts.length >= 3) {
    return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:${parts[2].padStart(2, '0')}`;
  }
  return clean;
};

export const TempoOciosoView: React.FC = () => {
  const {
    separadores,
    temposOciosos,
    iniciarTempoOcioso,
    finalizarTempoOcioso,
    addTempoOciosoManual,
    updateTempoOcioso,
    deleteTempoOcioso,
    currentSupervisor,
    metricasProdutividade,
    configTemposOperacao,
    fetchMetricasProdutividade,
    updateConfigTemposOperacao,
    fetchHistoricoBipes,
    encerrarAtividade
  } = useApp()

  const todayStr = getSaoPauloNow().dateStr;

  // Estados para encerramento de atividade de separadores
  const [isZerandoMetricas, setIsZerandoMetricas] = useState(false);
  const [closingSeparador, setClosingSeparador] = useState<MetricasProdutividadeOperador | null>(null);
  const [isSubmittingEncerramento, setIsSubmittingEncerramento] = useState<boolean>(false);
  const [encerramentoFeedback, setEncerramentoFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Estados para zeragem de métricas de produtividade (Exclusivo Administrador)
  const [showZerarModal, setShowZerarModal] = useState<boolean>(false);
  const [zerarTargetOperadorId, setZerarTargetOperadorId] = useState<string | undefined>(undefined);

  // Estado para exclusão de métricas antigas (Exclusivo Cargos de Maior Nível / Administrador)
  const [showExcluirAntigasModal, setShowExcluirAntigasModal] = useState<boolean>(false);

  // Estados para exportação de CSV
  const [isExportingPausasCsv, setIsExportingPausasCsv] = useState<boolean>(false);
  const [isExportingBipesCsv, setIsExportingBipesCsv] = useState<boolean>(false);

  // Permissões Hierárquicas Oficiais
  const userLevel = currentSupervisor ? getHierarchyLevel(currentSupervisor.cargo, currentSupervisor.role, currentSupervisor.email) : 1;
  const isDirectSuperior = userLevel >= 2;
  const isMasterHighestLevel = currentSupervisor ? isMasterOrAdmin(currentSupervisor.cargo, currentSupervisor.role, currentSupervisor.email) : false;

  // Admin Authorization State & Helpers
  const [isAdminAuthorized, setIsAdminAuthorized] = useState(false);
  const [adminPromptOpen, setAdminPromptOpen] = useState(false);
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);
  const [adminPromptDesc, setAdminPromptDesc] = useState<string>('Apenas administradores e autorizados podem alterar horários e personalizar registros.');

  const isDirectAdmin = currentSupervisor?.role === 'administrador' || (currentSupervisor?.cargo || '').toLowerCase().includes('administrador') || (currentSupervisor?.cargo || '').toLowerCase().includes('gerente');
  const hasFullAdminPrivilege = isDirectAdmin || isAdminAuthorized;
  const hasSuperiorPrivilege = isDirectSuperior || isAdminAuthorized;

  const requireAdminAuth = (action: () => void, description?: string) => {
    if (hasSuperiorPrivilege) {
      action();
    } else {
      if (description) setAdminPromptDesc(description);
      setPendingAdminAction(() => action);
      setAdminPromptOpen(true);
    }
  };

  // Quick Start Form State
  const [selectedSeparadorId, setSelectedSeparadorId] = useState<string>('');
  const [selectedTipo, setSelectedTipo] = useState<TipoTempoOcioso>('Almoço');
  const [observacao, setObservacao] = useState<string>('');
  const [customHoraInicio, setCustomHoraInicio] = useState<string>('');
  const [useCustomHoraInicio, setUseCustomHoraInicio] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Painel Ao Vivo & Configurações de Limiar de Pausa
  const [expandedOperadorId, setExpandedOperadorId] = useState<string | null>(null);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [limiarMinutosInput, setLimiarMinutosInput] = useState<number>(configTemposOperacao?.limiarPausaProlongadaMinutos || 60);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // Live timer tick for active pauses and live idle detection
  const [nowTime, setNowTime] = useState<number>(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchMetricasProdutividade();
  }, [fetchMetricasProdutividade]);

  // Sincroniza limiar quando atualizado via SSE
  useEffect(() => {
    if (configTemposOperacao?.limiarPausaProlongadaMinutos) {
      setLimiarMinutosInput(configTemposOperacao.limiarPausaProlongadaMinutos);
    }
  }, [configTemposOperacao?.limiarPausaProlongadaMinutos]);

  // Currently active pauses (status === 'em_andamento')
  const ativasHoje = useMemo(() => {
    return temposOciosos.filter(t => t.status === 'em_andamento');
  }, [temposOciosos]);

  // Set of separador IDs currently in pause
  const emPausaIds = useMemo(() => {
    return new Set(ativasHoje.map(t => t.separador_id));
  }, [ativasHoje]);

  // Helper centralizado para calcular o status operacional observável:
  // - Tempo ativo desde a última confirmação (descontando automaticamente almoço e pausas)
  // - Congelamento exato do contador durante pausas da supervisão
  // - Retomada contínua pós-pausa sem incluir o período pausado
  // - Retorno antecipado às 13h42 com cálculo de 30 min às 14h12
  // - Média entre confirmações como informação estritamente descritiva
  // - Não classifica excesso sobre a média como ociosidade automática
  const getOperadorAtividadeStatus = (metrica?: MetricasProdutividadeOperador, isPaused: boolean = false) => {
    if (!metrica) {
      return {
        mediaMin: 0,
        mediaFormatada: '—',
        tempoEntreBipesMin: 0,
        tempoEntreBipesFormatado: '0 min',
        pausasDescontadasMin: 0,
        pausasDescontadasFormatado: '0 min',
        elapsedSinceLastBipMin: 0,
        elapsedSinceLastBipFormatado: '0 min',
        isLiveRunning: false,
        situacao: 'sem_bipes',
        situacaoLabel: 'Sem confirmações no período',
        tempoAtivoTotalMinutos: 0,
        tempoAtivoTotalFormatado: '0 min',
        totalMinutosOciosos: 0,
        totalFormatado: '0 min',
        liveExceededMin: 0,
        liveExceededFormatado: '0 min'
      };
    }

    const activePauseRecord = ativasHoje.find(t => t.separador_id === metrica.operadorId);
    const opPausasSupervisao = temposOciosos.filter(t => t.separador_id === metrica.operadorId && t.data === todayStr);
    const pausasSupervisaoHoje = opPausasSupervisao.map(to => ({
      inicioMs: parseHoraToMs(todayStr, to.hora_inicio),
      fimMs: to.hora_fim ? parseHoraToMs(todayStr, to.hora_fim) : null,
      tipo: to.tipo
    })).filter(p => p.inicioMs > 0);

    const activePause = (isPaused || Boolean(activePauseRecord)) && activePauseRecord ? {
      inicioMs: parseHoraToMs(todayStr, activePauseRecord.hora_inicio) || nowTime,
      tipo: activePauseRecord.tipo
    } : null;

    const liveStatus = calcularStatusOperadorAoVivo({
      nowMs: nowTime,
      lastBipMs: metrica.ultimoBipTimestamp ? new Date(metrica.ultimoBipTimestamp).getTime() : null,
      isEncerrado: metrica.atividadeEncerrada === true,
      encerradoEm: metrica.atividadeEncerradaEm,
      isPaused: Boolean(isPaused || activePause),
      activePause,
      pausasSupervisaoHoje
    });

    const mediaMin = metrica.mediaIntervaloMinutos || 0;
    const temMultiplosBipes = (metrica.totalLotesHoje || 0) > 1;

    let situacao: string = liveStatus.status;
    let situacaoLabel = liveStatus.label;
    if (isPaused && activePauseRecord) {
      situacao = 'em_pausa';
      situacaoLabel = `Em Pausa (${activePauseRecord.tipo})`;
    } else if (metrica.atividadeEncerrada) {
      situacao = 'encerrado';
      situacaoLabel = 'Atividade encerrada';
    } else if (metrica.totalLotesHoje === 0) {
      situacao = 'sem_bipes';
      situacaoLabel = 'Sem confirmações hoje';
    } else if (metrica.totalLotesHoje === 1) {
      situacao = 'primeiro_bipe';
      situacaoLabel = '1ª confirmação registrada';
    }

    const tempoAtivoTotalMinutos = metrica.tempoAtivoTotalMinutos || 0;
    const tempoAtivoTotalFormatado = metrica.tempoAtivoTotalFormatado || formatDurationStandard(tempoAtivoTotalMinutos);

    return {
      mediaMin,
      mediaFormatada: temMultiplosBipes && mediaMin > 0 ? formatDurationStandard(mediaMin) : '—',
      tempoEntreBipesMin: liveStatus.tempoEntreBipesMin,
      tempoEntreBipesFormatado: liveStatus.tempoEntreBipesFormatado,
      pausasDescontadasMin: liveStatus.pausasDescontadasMin,
      pausasDescontadasFormatado: liveStatus.pausasDescontadasFormatado,
      elapsedSinceLastBipMin: liveStatus.elapsedActiveMin,
      elapsedSinceLastBipFormatado: liveStatus.elapsedActiveFormatado,
      isLiveRunning: liveStatus.isLiveRunning,
      situacao,
      situacaoLabel,
      tempoAtivoTotalMinutos,
      tempoAtivoTotalFormatado,
      totalMinutosOciosos: 0,
      totalFormatado: '0 min',
      liveExceededMin: 0,
      liveExceededFormatado: '0 min'
    };
  };

  const getOperadorIdleStatus = getOperadorAtividadeStatus;

  // Resumo de Produtividade entre lotes (Hoje)
  const productivitySummary = useMemo(() => {
    const totalLotes = metricasProdutividade.reduce((acc, m) => acc + (m.totalLotesHoje || 0), 0);
    const totalCaixas = metricasProdutividade.reduce((acc, m) => acc + (m.totalCaixasHoje || 0), 0);
    const totalItens = metricasProdutividade.reduce((acc, m) => acc + (m.totalItensHoje || 0), 0);
    const validMetrics = metricasProdutividade.filter(m => m.intervalosConsiderados > 0);
    let mediaGeral = 0;
    if (validMetrics.length > 0) {
      const sum = validMetrics.reduce((acc, m) => acc + m.mediaIntervaloMinutos, 0);
      mediaGeral = Number((sum / validMetrics.length).toFixed(1));
    }

    const formatInterval = (min: number) => {
      if (min <= 0) return '0 min';
      const m = Math.floor(min);
      const s = Math.round((min - m) * 60);
      if (m === 0) return `${s}s`;
      return s > 0 ? `${m}m ${s}s` : `${m}m`;
    };

    return {
      totalLotes,
      totalCaixas,
      totalItens,
      mediaGeral,
      mediaGeralFormatada: validMetrics.length > 0 ? formatInterval(mediaGeral) : 'Sem intervalos válidos'
    };
  }, [metricasProdutividade]);

  // Estados & Memo para a tabela "Monitoramento de Confirmação de Lotes"
  const [searchMediaBipes, setSearchMediaBipes] = useState<string>('');
  const [filtroMediaBipesStatus, setFiltroMediaBipesStatus] = useState<'todos' | 'operando' | 'em_pausa' | 'com_confirmacoes'>('todos');
  const [sortMediaBipes, setSortMediaBipes] = useState<'lotes' | 'tempo_decorrido' | 'media' | 'nome'>('lotes');

  const filteredMediaBipesList = useMemo(() => {
    let list = [...metricasProdutividade];

    if (searchMediaBipes.trim()) {
      const q = searchMediaBipes.toLowerCase();
      list = list.filter(m => m.nomeOperador.toLowerCase().includes(q));
    }

    if (filtroMediaBipesStatus === 'em_pausa') {
      list = list.filter(m => emPausaIds.has(m.operadorId));
    } else if (filtroMediaBipesStatus === 'operando') {
      list = list.filter(m => !emPausaIds.has(m.operadorId) && !m.atividadeEncerrada);
    } else if (filtroMediaBipesStatus === 'com_confirmacoes') {
      list = list.filter(m => (m.totalLotesHoje || 0) > 0);
    }

    list.sort((a, b) => {
      const isPausedA = emPausaIds.has(a.operadorId);
      const isPausedB = emPausaIds.has(b.operadorId);
      const statusA = getOperadorAtividadeStatus(a, isPausedA);
      const statusB = getOperadorAtividadeStatus(b, isPausedB);

      if (sortMediaBipes === 'lotes') {
        return (b.totalLotesHoje || 0) - (a.totalLotesHoje || 0);
      }
      if (sortMediaBipes === 'tempo_decorrido') {
        return statusB.elapsedSinceLastBipMin - statusA.elapsedSinceLastBipMin;
      }
      if (sortMediaBipes === 'media') {
        if (a.mediaIntervaloMinutos <= 0) return 1;
        if (b.mediaIntervaloMinutos <= 0) return -1;
        return a.mediaIntervaloMinutos - b.mediaIntervaloMinutos;
      }
      if (sortMediaBipes === 'nome') {
        return a.nomeOperador.localeCompare(b.nomeOperador);
      }
      return 0;
    });

    return list;
  }, [metricasProdutividade, searchMediaBipes, filtroMediaBipesStatus, sortMediaBipes, emPausaIds, nowTime]);

  // Modals state
  const [finishingRecord, setFinishingRecord] = useState<TempoOcioso | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<TempoOcioso | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<TempoOcioso | null>(null);

  // Filters State
  const [filtroData, setFiltroData] = useState<'hoje' | 'custom'>('hoje');
  const [customDataInicio, setCustomDataInicio] = useState<string>(todayStr);
  const [filtroSeparador, setFiltroSeparador] = useState<string>('todos');
  const [filtroTipo, setFiltroTipo] = useState<string>('todos');
  const [filtroStatus, setFiltroStatus] = useState<'todos' | 'em_andamento' | 'finalizado'>('todos');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Navegação de Abas do Histórico
  const [activeTabHistorico, setActiveTabHistorico] = useState<'pausas' | 'bipes'>('pausas');

  // Estados exclusivos da consulta de "Histórico de Bipes"
  const [periodoBipes, setPeriodoBipes] = useState<PeriodoHistoricoBipes>('hoje');
  const [customDataBipes, setCustomDataBipes] = useState<string>(todayStr);
  const [customInicioBipes, setCustomInicioBipes] = useState<string>(todayStr);
  const [customFimBipes, setCustomFimBipes] = useState<string>(todayStr);
  const [filtroSeparadorBipes, setFiltroSeparadorBipes] = useState<string>('todos');
  const [searchBipes, setSearchBipes] = useState<string>('');
  const [relatorioBipes, setRelatorioBipes] = useState<RelatorioHistoricoBipesResponse | null>(null);
  const [isLoadingBipes, setIsLoadingBipes] = useState<boolean>(false);
  const [expandedSeparadorBipesIds, setExpandedSeparadorBipesIds] = useState<Set<string>>(new Set());

  const toggleExpandSeparadorBipes = (id: string) => {
    setExpandedSeparadorBipesIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const loadHistoricoBipes = useCallback(async () => {
    setIsLoadingBipes(true);
    try {
      const dates = getPeriodoHistoricoBipesDates(periodoBipes, customDataBipes, customInicioBipes, customFimBipes);
      const res = await fetchHistoricoBipes({
        periodo: periodoBipes,
        dataInicio: dates.dataInicio,
        dataFim: dates.dataFim,
        operadorId: filtroSeparadorBipes !== 'todos' ? filtroSeparadorBipes : undefined
      });
      if (res) {
        setRelatorioBipes(res);
      }
    } catch (err) {
      console.warn('Erro ao carregar histórico consolidado de bipes:', err);
    } finally {
      setIsLoadingBipes(false);
    }
  }, [periodoBipes, customDataBipes, customInicioBipes, customFimBipes, filtroSeparadorBipes, fetchHistoricoBipes]);

  useEffect(() => {
    if (activeTabHistorico === 'bipes') {
      loadHistoricoBipes();
    }
  }, [activeTabHistorico, loadHistoricoBipes]);

  // Quick list of active separators
  const activeSeparadores = useMemo(() => {
    return separadores.filter(s => s.ativo).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [separadores]);

  const effectiveRelatorioBipes = useMemo<RelatorioHistoricoBipesResponse>(() => {
    if (relatorioBipes && Array.isArray(relatorioBipes.separadores) && relatorioBipes.separadores.length > 0) {
      return relatorioBipes;
    }
    const defaultPeriodoLabel = periodoBipes === 'hoje' ? 'Hoje' : (periodoBipes === 'ontem' ? 'Ontem' : 'Hoje');
    return {
      periodo: periodoBipes,
      periodoLabel: relatorioBipes?.periodoLabel || defaultPeriodoLabel,
      dataInicio: relatorioBipes?.dataInicio || todayStr,
      dataFim: relatorioBipes?.dataFim || todayStr,
      limiarMinutos: relatorioBipes?.limiarMinutos || 60,
      totalLotesGeral: relatorioBipes?.totalLotesGeral || 0,
      totalCaixasGeral: relatorioBipes?.totalCaixasGeral || 0,
      totalItensGeral: relatorioBipes?.totalItensGeral || 0,
      totalIntervalosValidosGeral: relatorioBipes?.totalIntervalosValidosGeral || 0,
      mediaGeralMinutos: relatorioBipes?.mediaGeralMinutos || 0,
      mediaGeralFormatada: relatorioBipes?.mediaGeralFormatada || 'Sem intervalos válidos',
      totalTempoEntreBipesGeralMinutos: relatorioBipes?.totalTempoEntreBipesGeralMinutos || 0,
      totalTempoEntreBipesGeralFormatado: relatorioBipes?.totalTempoEntreBipesGeralFormatado || '0 min',
      totalPausasDescontadasGeralMinutos: relatorioBipes?.totalPausasDescontadasGeralMinutos || 0,
      totalPausasDescontadasGeralFormatado: relatorioBipes?.totalPausasDescontadasGeralFormatado || '0 min',
      tempoAtivoTotalGeralMinutos: relatorioBipes?.tempoAtivoTotalGeralMinutos || 0,
      tempoAtivoTotalGeralFormatado: relatorioBipes?.tempoAtivoTotalGeralFormatado || '0 min',
      tempoOciosoTotalGeralMinutos: relatorioBipes?.tempoOciosoTotalGeralMinutos || 0,
      tempoOciosoTotalGeralFormatado: relatorioBipes?.tempoOciosoTotalGeralFormatado || '0 min',
      separadores: activeSeparadores.map(s => ({
        operadorId: s.id,
        nomeOperador: s.nome,
        totalLotes: 0,
        totalCaixas: 0,
        totalItens: 0,
        totalIntervalosValidos: 0,
        mediaIntervaloMinutos: 0,
        mediaIntervaloFormatada: '—',
        tempoAtivoTotalMinutos: 0,
        tempoAtivoTotalFormatado: '0 min',
        totalTempoEntreBipesMinutos: 0,
        totalTempoEntreBipesFormatado: '0 min',
        totalPausasDescontadasMinutos: 0,
        totalPausasDescontadasFormatado: '0 min',
        tempoOciosoTotalMinutos: 0,
        tempoOciosoTotalFormatado: '0 min',
        temDados: false,
        motivoSemDados: 'Sem bipes no período',
        diasComAtividade: 0,
        intervalos: [],
        totalLotesOriginais: 0
      }))
    };
  }, [relatorioBipes, periodoBipes, todayStr, activeSeparadores]);

  const filteredSeparadoresBipes = useMemo(() => {
    let list = effectiveRelatorioBipes.separadores;
    if (filtroSeparadorBipes !== 'todos') {
      list = list.filter(s => s.operadorId === filtroSeparadorBipes);
    }
    if (searchBipes.trim()) {
      const q = searchBipes.toLowerCase();
      list = list.filter(s => s.nomeOperador.toLowerCase().includes(q));
    }
    return list;
  }, [effectiveRelatorioBipes, filtroSeparadorBipes, searchBipes]);

  // Filtered records for history table
  const filteredRecords = useMemo(() => {
    return temposOciosos.filter(t => {
  const dataSelecionada =
  filtroData === 'hoje' ? todayStr : customDataInicio;

if (!dataSelecionada || t.data !== dataSelecionada) return false;
      if (filtroSeparador !== 'todos' && t.separador_id !== filtroSeparador) return false;
      if (filtroTipo !== 'todos' && t.tipo !== filtroTipo) return false;
      if (filtroStatus !== 'todos' && t.status !== filtroStatus) return false;

      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const nomeMatch = t.separador_nome.toLowerCase().includes(query);
        const obsMatch = (t.observacao || '').toLowerCase().includes(query);
        const tipoMatch = t.tipo.toLowerCase().includes(query);
        if (!nomeMatch && !obsMatch && !tipoMatch) return false;
      }

      return true;
    });
  }, [temposOciosos, filtroData, todayStr, customDataInicio, filtroSeparador, filtroTipo, filtroStatus, searchTerm]);

  // Tempo Ocioso Acumulado de cada colaborador
  const tempoAcumuladoPorSeparador = useMemo(() => {
    const map = new Map<string, { 
      totalMinutos: number; 
      minutosOciososEfetivos: number; 
      qtdPausas: number 
    }>();
    
    const recordsParaCalculo = temposOciosos.filter(t => {
      const dataSelecionada =
  filtroData === 'hoje' ? todayStr : customDataInicio;

if (!dataSelecionada || t.data !== dataSelecionada) return false;
      return true;
    });

    recordsParaCalculo.forEach(t => {
      const current = map.get(t.separador_id) || { 
        totalMinutos: 0, 
        minutosOciososEfetivos: 0, 
        qtdPausas: 0 
      };
      const duracao = t.duracao_minutos || 0;
      current.totalMinutos += duracao;
      current.qtdPausas += 1;
      
      const ociosoEfetivo = getMinutosOciososEfetivos(t);
      current.minutosOciososEfetivos += ociosoEfetivo;

      map.set(t.separador_id, current);
    });

    return map;
  }, [temposOciosos, filtroData, todayStr, customDataInicio]);

  // Metrics summary
  const metrics = useMemo(() => {
    const todayRecords = temposOciosos.filter(t => t.data === todayStr);
    const totalOciosoEfetivoHoje = todayRecords.reduce((acc, t) => acc + getMinutosOciososEfetivos(t), 0);
    const duracaoTotalGeral = todayRecords.reduce((acc, t) => acc + (t.duracao_minutos || 0), 0);

    return {
      emPausaAgora: ativasHoje.length,
      totalOciosoEfetivoHoje,
      duracaoTotalGeral,
      totalRegistrosHoje: todayRecords.length
    };
  }, [temposOciosos, todayStr, ativasHoje]);

  // Handle Quick Start Pause
  const handleIniciarPausa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeparadorId) {
      return;
    }

    setIsSubmitting(true);
    try {
      await iniciarTempoOcioso({
        separador_id: selectedSeparadorId,
        tipo: selectedTipo,
        observacao: observacao.trim() || undefined,
        hora_inicio: useCustomHoraInicio && customHoraInicio ? customHoraInicio : undefined
      });
      setSelectedSeparadorId('');
      setObservacao('');
      setCustomHoraInicio('');
      setUseCustomHoraInicio(false);
    } catch (err: any) {
      alert(err.message || 'Erro ao iniciar pausa');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Confirmar encerramento de atividade do separador
  const handleConfirmEncerramento = async () => {
    if (!closingSeparador || isSubmittingEncerramento) return;
    setIsSubmittingEncerramento(true);
    setEncerramentoFeedback(null);

    try {
      const res = await encerrarAtividade(closingSeparador.operadorId);
      if (res.success) {
        setEncerramentoFeedback({ type: 'success', message: res.message || 'Atividade encerrada com sucesso!' });
        setTimeout(() => {
          setClosingSeparador(null);
          setIsSubmittingEncerramento(false);
          setEncerramentoFeedback(null);
        }, 850);
      } else {
        setEncerramentoFeedback({ type: 'error', message: res.message || 'Erro ao encerrar atividade.' });
        setIsSubmittingEncerramento(false);
      }
    } catch (err: any) {
      setEncerramentoFeedback({ type: 'error', message: err?.message || 'Falha de comunicação ao encerrar.' });
      setIsSubmittingEncerramento(false);
    }
  };

  // Export filtered table to Excel
  const handleExportExcel = () => {
    const rows = filteredRecords.map((t, idx) => {
      const tol = getToleranciaMinutos(t.tipo);
      const dur = t.duracao_minutos || 0;
      const ocioso = getMinutosOciososEfetivos(t);

      return {
        'Nº': idx + 1,
        'Data': t.data,
        'Colaborador': t.separador_nome,
        'Motivo / Tipo': t.tipo,
        'Hora Início': formatTimeDisplay(t.hora_inicio),
        'Hora Fim': t.hora_fim ? formatTimeDisplay(t.hora_fim) : 'Em Andamento',
        'Duração Total': t.duracao_minutos !== undefined ? `${dur} min` : 'Em curso',
        'Tolerância Permitida': `${tol} min`,
        'Ociosidade (Excedente)': ocioso === 0 ? '0 min (Dentro da tolerância)' : `+${ocioso} min excedentes`,
        'Status': t.status === 'em_andamento' ? 'EM ANDAMENTO' : 'FINALIZADO',
        'Observação': t.observacao || ''
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tempo Ocioso');
    XLSX.writeFile(wb, `TEMPO_OCIOSO_${filtroData === 'hoje' ? todayStr : 'RELATORIO'}.xlsx`);
  };

  // Helper universal para geração e download de arquivos CSV no padrão UTF-8 com BOM e separador ';'
  const exportCsvFile = (
    headers: string[],
    rows: (string | number | undefined | null)[][],
    filename: string
  ) => {
    const escapeCell = (val: string | number | undefined | null): string => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const headerLine = headers.map(escapeCell).join(';');
    const rowLines = rows.map((row) => row.map(escapeCell).join(';'));
    const csvContent = '\uFEFF' + [headerLine, ...rowLines].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Exportar dados filtrados de Pausas e Saídas em formato CSV (UTF-8 com BOM, delimitador ';')
  const handleExportPausasCsv = async () => {
    if (isExportingPausasCsv) return;

    if (!filteredRecords || filteredRecords.length === 0) {
      alert('Nenhum registro de pausa ou saída encontrado com os filtros selecionados para exportação.');
      return;
    }

    setIsExportingPausasCsv(true);
    try {
      // Validação de permissões no backend
      if (currentSupervisor?.email) {
        try {
          const authRes = await fetch('/api/tempos-operacao/validar-exportacao', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_email: currentSupervisor.email,
              tipo_exportacao: 'Pausas e Saídas',
              formato: 'CSV'
            })
          });
          if (!authRes.ok) {
            const authData = await authRes.json();
            alert(authData.error || 'Acesso não autorizado para exportar dados.');
            setIsExportingPausasCsv(false);
            return;
          }
        } catch (err) {
          console.warn('Verificação de permissão no backend offline:', err);
        }
      }

      const headers = [
        'Nº',
        'Data',
        'Colaborador',
        'Tipo de Ocorrência',
        'Motivo',
        'Data e Hora de Início',
        'Data e Hora de Retorno',
        'Hora Início',
        'Hora Retorno',
        'Duração',
        'Tolerância Permitida',
        'Ociosidade (Excedente)',
        'Status',
        'Observação'
      ];

      const rows = filteredRecords.map((t, idx) => {
        const tol = getToleranciaMinutos(t.tipo);
        const dur = t.duracao_minutos || 0;
        const ocioso = getMinutosOciososEfetivos(t);
        const isEmAndamento = t.status === 'em_andamento';

        return [
          idx + 1,
          t.data,
          t.separador_nome,
          t.tipo,
          t.observacao ? `${t.tipo} - ${t.observacao}` : t.tipo,
          `${t.data} ${formatTimeDisplay(t.hora_inicio)}`,
          isEmAndamento || !t.hora_fim ? '' : `${t.data} ${formatTimeDisplay(t.hora_fim)}`,
          formatTimeDisplay(t.hora_inicio),
          isEmAndamento || !t.hora_fim ? '' : formatTimeDisplay(t.hora_fim),
          isEmAndamento ? 'Em andamento' : `${dur} min`,
          `${tol} min`,
          ocioso === 0 ? '0 min (Dentro da tolerância)' : `+${ocioso} min excedentes`,
          isEmAndamento ? 'Em andamento' : 'Finalizado',
          t.observacao || ''
        ];
      });

      let dataInicioStr = todayStr;
      let dataFimStr = todayStr;
      if (filtroData === 'hoje') {
        dataInicioStr = todayStr;
        dataFimStr = todayStr;
      } else if (filtroData === 'custom' && customDataInicio) {
        dataInicioStr = customDataInicio;
        dataFimStr = customDataInicio;
      } else {
        const dates = filteredRecords.map((r) => r.data).filter(Boolean).sort();
        if (dates.length > 0) {
          dataInicioStr = dates[0];
          dataFimStr = dates[dates.length - 1];
        }
      }

      const filename = `pausas_saidas_${dataInicioStr}_a_${dataFimStr}.csv`;
      exportCsvFile(headers, rows, filename);
    } catch (err: any) {
      console.error('Erro ao exportar CSV de Pausas e Saídas:', err);
      alert('Ocorreu um erro ao gerar o arquivo CSV de Pausas e Saídas: ' + (err?.message || 'Falha inesperada'));
    } finally {
      setIsExportingPausasCsv(false);
    }
  };

  // Exportar dados filtrados do Histórico de Bipes em formato CSV (UTF-8 com BOM, delimitador ';')
  const handleExportHistoricoBipesCsv = async (porLote = false) => {
    if (isExportingBipesCsv) return;

    if (!relatorioBipes || !filteredSeparadoresBipes || filteredSeparadoresBipes.length === 0) {
      alert('Nenhum dado de bipes encontrado com os filtros selecionados para exportação.');
      return;
    }

    setIsExportingBipesCsv(true);
    try {
      // Validação de permissões no backend
      if (currentSupervisor?.email) {
        try {
          const authRes = await fetch('/api/tempos-operacao/validar-exportacao', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_email: currentSupervisor.email,
              tipo_exportacao: 'Histórico de Bipes',
              formato: 'CSV'
            })
          });
          if (!authRes.ok) {
            const authData = await authRes.json();
            alert(authData.error || 'Acesso não autorizado para exportar dados.');
            setIsExportingBipesCsv(false);
            return;
          }
        } catch (err) {
          console.warn('Verificação de permissão no backend offline:', err);
        }
      }

      if (porLote) {
        const headers = ['Separador', 'Lote Confirmado (ID)', 'Data da Confirmação',
          'Quantidade de Picklists', 'Total de Itens do Lote', 'Média de Itens por Picklist',
          'Maior Picklist (Itens)', 'Menor Picklist (Itens)'];
        const rows = filteredSeparadoresBipes.flatMap(s => (s.lotesConfirmados ?? []).map(lote => [
          formatNormalName(s.nomeOperador), lote.id, lote.confirmadoEm, lote.quantidadePicklists,
          lote.totalItens ?? '—',
          typeof lote.totalItens === 'number' && Number.isFinite(lote.totalItens)
            && Number.isFinite(lote.quantidadePicklists) && lote.quantidadePicklists > 0
            ? Number((lote.totalItens / lote.quantidadePicklists).toFixed(2)).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '—',
          lote.maiorItens ?? '—', lote.menorItens ?? '—'
        ]));
        const inicio = relatorioBipes.dataInicio || todayStr;
        const fim = relatorioBipes.dataFim || inicio;
        exportCsvFile(headers, rows, `picklists_por_lote_${inicio}_a_${fim}.csv`);
        return;
      }

      const headers = [
        'Nº',
        'Separador',
        'Produção Registrada',
        'Intervalos Válidos',
        'Ritmo Médio',
        'Tempo entre Bipes',
        'Pausas Descontadas',
        'Intervalo Descontando Pausas',
        'Dias com Atividade',
        'Período Consultado',
        'Data Início',
        'Data Fim'
      ];

      const rows = filteredSeparadoresBipes.map((s, idx) => [
        idx + 1,
        formatNormalName(s.nomeOperador),
        `${s.totalLotes} ${s.totalLotes === 1 ? 'lote' : 'lotes'}`,
        `${s.totalIntervalosValidos} ${s.totalIntervalosValidos === 1 ? 'intervalo' : 'intervalos'}`,
        s.mediaIntervaloFormatada,
        s.totalTempoEntreBipesFormatado || '0 min',
        s.totalPausasDescontadasFormatado || '0 min',
        s.tempoAtivoTotalFormatado || '0 min',
        s.diasComAtividade,
        relatorioBipes.periodoLabel,
        relatorioBipes.dataInicio,
        relatorioBipes.dataFim
      ]);

      const inicio = relatorioBipes.dataInicio || todayStr;
      const fim = relatorioBipes.dataFim || inicio;
      const filename = `historico_bipes_${inicio}_a_${fim}.csv`;
      exportCsvFile(headers, rows, filename);
    } catch (err: any) {
      console.error('Erro ao exportar CSV do Histórico de Bipes:', err);
      alert('Ocorreu um erro ao gerar o arquivo CSV do Histórico de Bipes: ' + (err?.message || 'Falha inesperada'));
    } finally {
      setIsExportingBipesCsv(false);
    }
  };

  // Export table Monitoramento de Confirmação de Lotes to Excel
  const handleExportMediaBipesExcel = () => {
    const rows = filteredMediaBipesList.map((m, idx) => {
      const isPaused = emPausaIds.has(m.operadorId);
      const pauseRecord = ativasHoje.find(t => t.separador_id === m.operadorId);
      const statusInfo = getOperadorAtividadeStatus(m, isPaused);

      let situacaoAtual = 'Sem confirmações hoje';
      if (m.atividadeEncerrada) {
        situacaoAtual = `Atividade encerrada às ${m.atividadeEncerradaEm ? formatTimeSP(m.atividadeEncerradaEm) : ''} (${m.atividadeEncerradaPor || 'Supervisor'})`;
      } else if (isPaused) {
        situacaoAtual = `Em Pausa (${pauseRecord?.tipo || 'Intervalo'})`;
      } else if (m.totalLotesHoje === 0) {
        situacaoAtual = 'Sem confirmações hoje';
      } else if (m.totalLotesHoje === 1) {
        situacaoAtual = '1ª confirmação registrada';
      } else {
        situacaoAtual = `Em operação (${statusInfo.elapsedSinceLastBipMin} min decorridos)`;
      }

      return {
        'Nº': idx + 1,
        'Separador': formatNormalName(m.nomeOperador),
        'Lotes Bipados': m.totalLotesHoje || 0,
        'Caixas Processadas': m.totalCaixasHoje || 0,
        'Itens Processados': m.totalItensHoje || 0,
        'Ritmo Médio entre Bipes': m.totalLotesHoje === 0 ? 'Sem bipes' : m.totalLotesHoje === 1 ? '1º lote (sem intervalo)' : formatDurationStandard(m.mediaIntervaloMinutos),
        'Intervalos Registrados': m.intervalosConsiderados || 0,
        'Tempo Ativo Total em Intervalos': m.tempoAtivoTotalFormatado || '0 min',
        'Tempo entre Bipes (Bruto)': m.totalLotesHoje === 0 ? '—' : statusInfo.tempoEntreBipesFormatado,
        'Pausas Descontadas': m.totalLotesHoje === 0 ? '—' : statusInfo.pausasDescontadasFormatado,
        'Tempo desde Última Confirmação (Ativo)': m.totalLotesHoje === 0 ? '—' : statusInfo.elapsedSinceLastBipFormatado,
        'Situação Atual': situacaoAtual,
        'Estado da Atividade': m.atividadeEncerrada ? 'Encerrada' : 'Ativo',
        'Último Bipe (Horário SP)': m.ultimoBipTimestamp ? formatTimeDisplay(m.ultimoBipTimestamp) : 'Nenhum bipe hoje',
        'Tempo Decorrido': m.ultimoBipTimestamp ? formatRelativeSP(m.ultimoBipTimestamp) : '—',
        'Nota': 'O tempo entre confirmações não representa necessariamente tempo parado.'
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ritmo e Confirmacoes');
    XLSX.writeFile(wb, `CONFIRMACOES_RITMO_${todayStr}.xlsx`);
  };

  // Exportar somente o resumo e as picklists por lote dos filtros selecionados.
  const handleExportHistoricoBipesExcel = () => {
    if (!relatorioBipes || !filteredSeparadoresBipes.length) {
      alert('Nenhum dado de bipes disponível para exportação.');
      return;
    }

    const horarioRegistrado = (hora?: string) => {
      const value = hora?.trim();
      return value && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value) ? value : undefined;
    };
    const instanteIntervalo = (intervalo: DetalheIntervaloBipe) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(intervalo.data || '')) return -Infinity;
      const hora = horarioRegistrado(intervalo.horarioBipeSeguinte)
        || horarioRegistrado(intervalo.horarioBipeAnterior) || '00:00:00';
      const timestamp = Date.parse(`${intervalo.data}T${hora.length === 5 ? `${hora}:00` : hora}-03:00`);
      return Number.isFinite(timestamp) ? timestamp : -Infinity;
    };

    const resumoRows = filteredSeparadoresBipes.map((s, idx) => {
      // Compare data + hora, sem depender da ordem da API nem alterar o histórico.
      // Os dois horários sempre vêm do mesmo intervalo; não estimamos o próximo bipe.
      const ultimoIntervalo = (s.intervalos ?? []).reduce<DetalheIntervaloBipe | undefined>((latest, intervalo) => {
        const timestamp = instanteIntervalo(intervalo);
        return timestamp > (latest ? instanteIntervalo(latest) : -Infinity) ? intervalo : latest;
      }, undefined);
      return {
        'Nº': idx + 1,
        'Separador': formatNormalName(s.nomeOperador),
        'Lotes Bipados': s.totalLotes,
        'Caixas Processadas': s.totalCaixas || 0,
        'Itens Processados': s.totalItens || 0,
        'Intervalos Registrados': s.totalIntervalosValidos,
        'Ritmo Médio entre Bipes': s.mediaIntervaloFormatada,
        'Horário do Último Bipe': horarioRegistrado(ultimoIntervalo?.horarioBipeAnterior) ?? '—',
        'Horário do Bipe Seguinte': horarioRegistrado(ultimoIntervalo?.horarioBipeSeguinte) ?? '—',
        'Dias com Atividade': s.diasComAtividade,
        'Período Consultado': relatorioBipes.periodoLabel,
        'Data Início': relatorioBipes.dataInicio,
        'Data Fim': relatorioBipes.dataFim,
        'Maior Picklist': (() => {
          const valores = (s.lotesConfirmados ?? []).map(lote => lote.maiorItens)
            .filter((valor): valor is number => typeof valor === 'number' && Number.isFinite(valor));
          return valores.length ? Math.max(...valores) : '—';
        })(),
        'Menor Picklist': (() => {
          const valores = (s.lotesConfirmados ?? []).map(lote => lote.menorItens)
            .filter((valor): valor is number => typeof valor === 'number' && Number.isFinite(valor));
          return valores.length ? Math.min(...valores) : '—';
        })()
      };
    });

    const wb = XLSX.utils.book_new();
    const wsResumo = XLSX.utils.json_to_sheet(resumoRows);
    wsResumo['!cols'] = [6, 28, 14, 18, 18, 20, 26, 24, 24, 18, 28, 14, 14, 18, 18].map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo por Separador');

    const picklistsPorLoteRows = filteredSeparadoresBipes.flatMap(s =>
      (s.lotesConfirmados ?? []).map(lote => ({
        'Separador': formatNormalName(s.nomeOperador),
        'Lote Confirmado (ID)': lote.id,
        'Data da Confirmação': lote.confirmadoEm,
        'Quantidade de Picklists': lote.quantidadePicklists,
        'Total de Itens do Lote': lote.totalItens ?? '—',
        'Média de Itens por Picklist': typeof lote.totalItens === 'number' && Number.isFinite(lote.totalItens)
          && Number.isFinite(lote.quantidadePicklists) && lote.quantidadePicklists > 0
          ? Number((lote.totalItens / lote.quantidadePicklists).toFixed(2)) : '—',
        'Maior Picklist (Itens)': lote.maiorItens ?? '—',
        'Menor Picklist (Itens)': lote.menorItens ?? '—'
      }))
    );
    // A segunda aba permanece disponível com cabeçalhos mesmo sem lotes identificados.
    const wsPicklists = XLSX.utils.json_to_sheet(picklistsPorLoteRows, {
      header: ['Separador', 'Lote Confirmado (ID)', 'Data da Confirmação', 'Quantidade de Picklists',
        'Total de Itens do Lote', 'Média de Itens por Picklist', 'Maior Picklist (Itens)', 'Menor Picklist (Itens)']
    });
    wsPicklists['!cols'] = [25, 36, 28, 25, 25, 28, 25, 25].map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(wb, wsPicklists, 'Picklists por Lote');


    XLSX.writeFile(wb, `HISTORICO_BIPES_${relatorioBipes.periodo || 'CONSULTA'}_${todayStr}.xlsx`);
  };

  // Calculate elapsed time info for active pauses
  const getElapsedInfo = (record: TempoOcioso) => {
    if (!record.hora_inicio) return { elapsedStr: '00:00', minutes: 0, isExceeded: false, excessMin: 0, tolerancia: 10 };
    try {
      const startTimeMs = parseSaoPauloDateTime(record.data, record.hora_inicio);
      if (!startTimeMs) return { elapsedStr: '00:00', minutes: 0, isExceeded: false, excessMin: 0, tolerancia: 10 };

      let diffMs = nowTime - startTimeMs;
      if (diffMs < 0) diffMs = 0;

      const totalSecs = Math.floor(diffMs / 1000);
      const totalMins = Math.floor(totalSecs / 60);
      const hrs = Math.floor(totalSecs / 3600);
      const mins = Math.floor((totalSecs % 3600) / 60);
      const secs = totalSecs % 60;

      const tol = getToleranciaMinutos(record.tipo);
      const isExceeded = totalMins > tol;
      const excessMin = isExceeded ? totalMins - tol : 0;

      let elapsedStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      if (hrs > 0) {
        elapsedStr = `${hrs}h ${String(mins).padStart(2, '0')}m`;
      } else if (totalMins > 0) {
        elapsedStr = `${totalMins}m ${String(secs).padStart(2, '0')}s`;
      }

      return { elapsedStr, minutes: totalMins, isExceeded, excessMin, tolerancia: tol };
    } catch {
      return { elapsedStr: '--:--', minutes: 0, isExceeded: false, excessMin: 0, tolerancia: 10 };
    }
  };
  const handleZerarMetricas = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (
      isZerandoMetricas ||
      currentSupervisor?.role !== 'administrador'
    ) {
      return;
    }

    const formulario = event.currentTarget;
    const campos = new FormData(formulario);

    const periodo = String(campos.get('periodo') || '');
    const operadorId = String(campos.get('operadorId') || '');
    const senhaAdministrador = String(campos.get('senha') || '');
    const confirmacao = String(campos.get('confirmacao') || '');

    if (confirmacao !== 'ZERAR') {
      alert('Digite ZERAR para confirmar.');
      return;
    }

    const alvo = operadorId === 'todos'
      ? 'TODOS os colaboradores'
      : formatNormalName(closingSeparador?.nomeOperador || '');

    const periodoTexto = periodo === 'hoje'
      ? 'hoje'
      : 'esta semana, desde segunda-feira';

    if (!window.confirm(
      `Zerar as métricas de ${alvo} referentes a ${periodoTexto}?\n\n` +
      'Os bipes e picklists originais serão preservados.'
    )) {
      return;
    }

    setIsZerandoMetricas(true);

    try {
      const resposta = await fetch(
        '/api/tempos-operacao/zerar-metricas',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            periodo,
            operadorId,
            emailAdministrador: currentSupervisor.email,
            senhaAdministrador,
            confirmacao
          })
        }
      );

      const resultado = await resposta.json();

      if (!resposta.ok || !resultado.success) {
        throw new Error(
          resultado.error || 'Não foi possível concluir a zeragem.'
        );
      }

      alert(resultado.message);
      window.location.reload();
    } catch (erro) {
      alert(
        erro instanceof Error
          ? erro.message
          : 'Falha na comunicação. Confira as métricas antes de tentar novamente.'
      );
    } finally {
      const senha = formulario.elements.namedItem('senha');

      if (senha instanceof HTMLInputElement) {
        senha.value = '';
      }

      setIsZerandoMetricas(false);
    }
  };
  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Banner / Metrics Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {/* Metric 1: Em Pausa Agora */}
        <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[10px] p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[11px] font-semibold text-[#D4C3B3] uppercase tracking-wider block">
              Em Pausa Agora
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-[#E08B2B]">
                {metrics.emPausaAgora}
              </span>
              <span className="text-xs text-[#D4C3B3]">colaboradores ao vivo</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-[8px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
            <Clock className="w-5 h-5 animate-pulse" />
          </div>
        </div>

        {/* Metric 2: Ociosidade Excedente Hoje */}
        <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[10px] p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[11px] font-semibold text-[#D4C3B3] uppercase tracking-wider block">
              Ociosidade Excedente (Hoje)
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-[#E08B2B]">
                {formatDurationFriendly(metrics.totalOciosoEfetivoHoje)}
              </span>
            </div>
            <p className="text-[10px] text-[#B8A898] mt-0.5">
              conta apenas minutos que ultrapassaram a tolerância
            </p>
          </div>
          <div className="w-10 h-10 rounded-[8px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
            <Timer className="w-5 h-5" />
          </div>
        </div>

        {/* Metric 3: Total Pausas */}
        <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[10px] p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[11px] font-semibold text-[#D4C3B3] uppercase tracking-wider block">
              Total de Pausas Registradas
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-[#F7EFE5]">
                {metrics.totalRegistrosHoje}
              </span>
              <span className="text-xs text-[#D4C3B3]">registros hoje</span>
            </div>
            <p className="text-[10px] text-[#B8A898] mt-0.5">
              soma de duração total: {formatDurationFriendly(metrics.duracaoTotalGeral)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-[8px] bg-[#2E1C2E] text-[#F7EFE5] flex items-center justify-center border border-[rgba(230,215,195,0.2)]">
            <History className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Grid: Left = Iniciar Pausa / Saída (Compact Clean) | Right = Active Pauses Live Monitor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Quick Start Form - Compact, Clean & Minimalist */}
        <div className="lg:col-span-6 bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] p-5 shadow-xl flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-2.5 border-b border-[rgba(230,215,195,0.1)] mb-3.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
                  <Play className="w-3.5 h-3.5 fill-[#E08B2B]/40" />
                </div>
                <div>
                  <h3 className="font-bold text-[#F7EFE5] text-sm tracking-tight">Iniciar Pausa / Saída</h3>
                  <p className="text-xs text-[#D4C3B3]">Controle instantâneo em tempo real</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-[#D4C3B3] text-[11px] font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>{new Date(nowTime).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              </div>
            </div>

            <form onSubmit={handleIniciarPausa} className="space-y-4">
              {/* 1. Colaborador */}
              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] uppercase tracking-wider mb-1">
                  Colaborador
                </label>
                <div className="relative">
                  <select
                    value={selectedSeparadorId}
                    onChange={(e) => setSelectedSeparadorId(e.target.value)}
                    required
                    className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] hover:border-[rgba(230,215,195,0.35)] focus:border-[#E08B2B] rounded-[6px] px-3 py-2.5 text-sm text-[#F7EFE5] font-medium transition-all appearance-none cursor-pointer"
                  >
                    <option value="">Selecione o colaborador...</option>
                    {activeSeparadores.map((s) => {
                      const isPaused = emPausaIds.has(s.id);
                      return (
                        <option key={s.id} value={s.id} disabled={isPaused} className="bg-[#231523] text-[#F7EFE5]">
                          {s.nome} {isPaused ? '(⏸️ JÁ EM PAUSA)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-[#D4C3B3]">
                    <ChevronDown className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>

              {/* 2. Motivo da Saída (Clean Minimalist Grid) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-semibold text-[#D4C3B3] uppercase tracking-wider">
                    Motivo da Saída
                  </label>
                  <span className="text-[10px] text-[#E08B2B] font-mono font-semibold">
                    Tolerância: {getToleranciaMinutos(selectedTipo)} min
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {TIPOS_PAUSA.map((item) => {
                    const Icon = item.icon;
                    const isSelected = selectedTipo === item.tipo;
                    return (
                      <button
                        key={item.tipo}
                        type="button"
                        onClick={() => setSelectedTipo(item.tipo)}
                        className={`px-3 py-2.5 min-h-[44px] rounded-[6px] border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#E08B2B]/20 border-[#E08B2B] text-[#F7EFE5] font-bold shadow-sm'
                            : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.15)] text-[#D4C3B3] hover:text-[#F7EFE5] hover:border-[rgba(230,215,195,0.3)]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#E08B2B]' : 'text-[#D4C3B3]'}`} />
                          <span className="text-xs leading-snug whitespace-normal">
                            {item.label}
                          </span>
                        </div>
                        <span className={`text-[11px] font-mono shrink-0 ${isSelected ? 'text-[#E08B2B] font-bold' : 'text-[#B8A898]'}`}>
                          {item.toleranciaMinutos}m
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Observação Opcional */}
              <div>
                <input
                  type="text"
                  placeholder="Observação ou justificativa (opcional)..."
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-3 py-2.5 text-sm text-[#F7EFE5] placeholder:text-[#B8A898] transition-all"
                />
              </div>

              {/* 4. Retroactive start time toggle (Admin Only) */}
              <div className="pt-0.5">
                <div className="flex items-center justify-between bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[6px] px-3 py-2.5 text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      if (!useCustomHoraInicio) {
                        requireAdminAuth(() => {
                          const sp = getSaoPauloNow();
                          if (!customHoraInicio) {
                            setCustomHoraInicio(sp.timeStr);
                          }
                          setUseCustomHoraInicio(true);
                        }, 'Apenas administradores e autorizados podem lançar saídas com horário retroativo.');
                      } else {
                        setUseCustomHoraInicio(false);
                      }
                    }}
                    className="text-xs text-[#D4C3B3] hover:text-[#F7EFE5] flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={useCustomHoraInicio}
                      readOnly
                      className="rounded-[3px] border-[rgba(230,215,195,0.3)] bg-[#140C14] text-[#E08B2B] focus:ring-0 pointer-events-none w-3 h-3"
                    />
                    <span>Horário retroativo</span>
                    {!hasFullAdminPrivilege && (
                      <span title="Requer permissão de administrador">
                        <Lock className="w-2.5 h-2.5 text-[#E08B2B]" />
                      </span>
                    )}
                  </button>
                  {useCustomHoraInicio && (
                    <input
                      type="time"
                      step="1"
                      value={customHoraInicio}
                      onChange={(e) => setCustomHoraInicio(e.target.value)}
                      className="bg-[#140C14] border border-[rgba(230,215,195,0.25)] focus:border-[#E08B2B] rounded-[4px] px-1.5 py-0.5 text-[11px] font-mono text-[#E08B2B]"
                    />
                  )}
                </div>
              </div>

              {/* 5. Clean Action Button */}
              <button
                type="submit"
                disabled={isSubmitting || !selectedSeparadorId}
                className="w-full py-2.5 px-3 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] active:bg-[#C87A22] disabled:opacity-40 disabled:cursor-not-allowed text-[#140C14] font-bold text-sm tracking-wide flex items-center justify-center gap-1.5 shadow-md shadow-[#E08B2B]/20 transition-all cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-[#140C14]" />
                <span>
                  {isSubmitting
                    ? 'Iniciando...'
                    : selectedSeparadorId
                    ? `Iniciar ${selectedTipo} • ${activeSeparadores.find(s => s.id === selectedSeparadorId)?.nome?.split(' ')[0] || ''}`
                    : `Iniciar ${selectedTipo}`}
                </span>
              </button>
            </form>
          </div>

          {/* Minimal Footer */}
          <div className="mt-2.5 pt-2 border-t border-[rgba(230,215,195,0.1)] flex items-center justify-between text-[10px] text-[#D4C3B3]">
            <span className="flex items-center gap-1">
              <Info className="w-3 h-3 text-[#E08B2B]" />
              <span>Pausas dentro da tolerância têm 0 min de ociosidade.</span>
            </span>
          </div>
        </div>

        {/* Right: Active Live Pauses Monitor */}
        <div className="lg:col-span-6 bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] p-5 shadow-xl flex flex-col justify-between">
          <div className="flex flex-col flex-1 min-h-0">
            <div className="flex items-center justify-between pb-2.5 border-b border-[rgba(230,215,195,0.1)] mb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
                  <Timer className="w-3.5 h-3.5 animate-spin" />
                </div>
                <div>
                  <h3 className="font-bold text-[#F7EFE5] text-sm">Painel Ao Vivo de Pausas</h3>
                  <p className="text-xs text-[#D4C3B3]">
                    Colaboradores em intervalo ou ociosidade em andamento
                  </p>
                </div>
              </div>

              {/* Status de colaboradores em pausa ao vivo */}
              <div className="flex items-center gap-2">
                <span className={`px-2.5 py-1 rounded-[6px] text-[11px] font-mono font-bold flex items-center gap-1.5 border ${
                  ativasHoje.length > 0
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}>
                  <span className={`w-2 h-2 rounded-full ${ativasHoje.length > 0 ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
                  {ativasHoje.length} {ativasHoje.length === 1 ? 'em pausa' : 'em pausa'}
                </span>
              </div>
            </div>

            {/* Pausas em Andamento */}
            {ativasHoje.length === 0 ? (
                  <div className="flex flex-1 min-h-[280px] flex-col items-center justify-center text-center px-4 py-10">
  <div className="w-16 h-16 rounded-[12px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] flex items-center justify-center mb-4">
    <CheckCircle2 className="w-8 h-8 text-emerald-400" />
  </div>

  <h3 className="text-base font-bold text-[#F7EFE5] leading-snug">
    Nenhum colaborador em pausa no momento
  </h3>

  <p className="text-sm text-[#D4C3B3] max-w-md mt-2 leading-relaxed">
    Todos os colaboradores ativos estão disponíveis e operando.
  </p>
</div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[360px] overflow-y-auto pr-1">
                    {ativasHoje.map((item) => {
                      const tipoConf = TIPOS_PAUSA.find(p => p.tipo === item.tipo) || TIPOS_PAUSA[0];
                      const Icon = tipoConf.icon;
                      const elapsed = getElapsedInfo(item);
                      const metrica = metricasProdutividade.find(m => m.operadorId === item.separador_id);

                      return (
                        <div
                          key={item.id}
                          className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] hover:border-[rgba(230,215,195,0.3)] rounded-[8px] p-3 flex flex-col justify-between shadow-md transition-all relative overflow-hidden"
                        >
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2">
                              <div className={`w-6 h-6 rounded-[6px] ${tipoConf.bg} ${tipoConf.color} flex items-center justify-center border ${tipoConf.border}`}>
                                <Icon className="w-3 h-3" />
                              </div>
                              <div>
                                <h4 className="text-xs font-bold text-[#F7EFE5] leading-tight">
                                  {item.separador_nome}
                                </h4>
                                <span className="text-[10px] text-[#D4C3B3] flex items-center gap-1">
                                  {item.tipo} • Início: <span className="font-mono text-[#F7EFE5] font-semibold">{item.hora_inicio}</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Tolerance & Status Pill */}
                          <div className="flex items-center justify-between text-[10px] my-1 bg-[#140C14] px-2 py-1 rounded-[4px] border border-[rgba(230,215,195,0.1)]">
                            <span className="text-[#D4C3B3]">
                              Tolerância: <strong className="text-[#F7EFE5] font-mono">{elapsed.tolerancia} min</strong>
                            </span>
                            {elapsed.isExceeded ? (
                              <span className="text-rose-400 font-bold font-mono">
                                +{elapsed.excessMin}m excedente
                              </span>
                            ) : (
                              <span className="text-emerald-400 font-semibold">
                                Dentro da tolerância
                              </span>
                            )}
                          </div>

                          {item.observacao && (
                            <p className="text-[10px] text-[#D4C3B3] bg-[#140C14] px-1.5 py-0.5 rounded-[4px] border border-[rgba(230,215,195,0.1)] my-0.5 truncate" title={item.observacao}>
                              💬 {item.observacao}
                            </p>
                          )}

                          {/* Área complementar de produtividade de lotes deste colaborador */}
                          <div className="my-1 border-t border-[rgba(230,215,195,0.08)] pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedOperadorId(expandedOperadorId === item.separador_id ? null : item.separador_id);
                              }}
                              className="text-[10px] text-[#B25E00] dark:text-[#E08B2B] hover:underline flex items-center gap-1 font-bold transition-colors cursor-pointer"
                            >
                              <Activity className="w-3 h-3" />
                              <span>{expandedOperadorId === item.separador_id ? 'Ocultar dados de lotes' : 'Ver produtividade de lotes (hoje)'}</span>
                            </button>

                            {expandedOperadorId === item.separador_id && (
                              <div className="mt-1 p-2.5 rounded-[8px] bg-[#140C14] border border-[#E08B2B]/30 text-[11px] space-y-1.5 animate-in fade-in duration-150 shadow-inner">
                                {!metrica || metrica.totalLotesHoje === 0 ? (
                                  <p className="text-[#D4C3B3] italic font-medium">
                                    Nenhuma confirmação de lote registrada hoje para este colaborador.
                                  </p>
                                ) : (
                                  (() => {
                                    const idleInfo = getOperadorIdleStatus(metrica, true);
                                    return (
                                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                                        <div>
                                          <span className="text-[#D4C3B3] font-semibold block text-[10px] uppercase">Total de lotes hoje:</span>
                                          <strong className="text-[#F7EFE5] font-mono font-black text-xs">{metrica.totalLotesHoje}</strong>
                                        </div>
                                        <div>
                                          <span className="text-[#D4C3B3] font-semibold block text-[10px] uppercase">Média entre bipes:</span>
                                          <strong className="text-[#E08B2B] font-mono font-black text-xs">{metrica.mediaIntervaloFormatada}</strong>
                                        </div>
                                        <div>
                                          <span className="text-[#D4C3B3] font-semibold block text-[10px] uppercase">Intervalos válidos:</span>
                                          <span className="text-[#F7EFE5] font-mono font-bold text-xs">{metrica.intervalosConsiderados}</span>
                                        </div>
                                        <div>
                                          <span className="text-rose-400 font-extrabold block text-[10px] uppercase">Quantidade de Minutos Ociosos:</span>
                                          <span className={`font-mono font-black text-xs px-1.5 py-0.5 rounded-[4px] inline-block mt-0.5 ${idleInfo.totalMinutosOciosos > 0 ? 'bg-rose-500/20 text-rose-300 font-extrabold border border-rose-500/35' : 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/35'}`}>
                                            {idleInfo.totalFormatado}
                                          </span>
                                        </div>
                                        {metrica.ultimoBipTimestamp && (
                                          <div className="col-span-2 pt-1 border-t border-[rgba(230,215,195,0.12)] text-[#D4C3B3] flex items-center gap-1.5 flex-wrap">
                                            <span>Última confirmação:</span>
                                            <span className="text-[#F7EFE5] font-mono font-bold">
                                              {formatTimeDisplay(metrica.ultimoBipTimestamp)}
                                            </span>
                                            <span className="text-[10px] text-[#E08B2B] font-semibold">
                                              ({formatRelativeSP(metrica.ultimoBipTimestamp)})
                                            </span>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()
                                )}
                              </div>
                            )}
                          </div>

                          <div className="mt-2 pt-2 border-t border-[rgba(230,215,195,0.1)] flex items-center justify-between">
                            {/* Live Timer badge */}
                            <div className="flex items-center gap-1.5">
                              <Timer className={`w-3 h-3 ${elapsed.isExceeded ? 'text-rose-400 animate-spin' : 'text-[#E08B2B] animate-spin'}`} />
                              <span className={`font-mono text-xs font-black tracking-wider ${elapsed.isExceeded ? 'text-rose-400' : 'text-[#E08B2B]'}`}>
                                {elapsed.elapsedStr}
                              </span>
                            </div>

                            {/* Card Actions */}
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  requireAdminAuth(() => {
                                    setDeletingRecord(item);
                                  }, 'Apenas administradores e autorizados podem excluir ou cancelar pausas em andamento.');
                                }}
                                className="p-1 rounded-[6px] bg-[#2E1C2E] hover:bg-rose-500/20 text-[#D4C3B3] hover:text-rose-400 border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
                                title="Excluir / Cancelar esta pausa"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setFinishingRecord(item)}
                                className="px-2.5 py-1 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] text-[#140C14] font-bold text-xs shadow-sm flex items-center gap-1 transition-all cursor-pointer"
                                title="Registrar retorno imediato"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Retorno</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
          </div>

          <div className="mt-3 pt-2 border-t border-[rgba(230,215,195,0.1)] text-[10px] text-[#B8A898] flex items-center justify-between">
            <span>
              Supervisor ativo: <strong className="text-[#F7EFE5]">{currentSupervisor?.name || 'Supervisor'}</strong>
            </span>
            <span className="font-mono text-emerald-400">● Sincronizado</span>
          </div>
        </div>
      </div>

      {/* Seção Dedicada: Acompanhamento de Confirmação de Lotes e Ritmo de Separação */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] shadow-xl overflow-hidden">
        {/* Table Header & Controls */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#F7EFE5] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#E08B2B]" />
              <span>Acompanhamento de Confirmação de Lotes e Ritmo</span>
            </h3>
            <p className="text-xs text-[#D4C3B3] mt-0.5">
              Monitoramento objetivo baseado em confirmações de lotes, ritmo médio e tempo decorrido ativo (Hoje)
            </p>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (currentSupervisor?.role !== 'administrador') {
                  requireAdminAuth(() => {
                    setZerarTargetOperadorId('todos');
                    setShowZerarModal(true);
                  }, 'A opção de zerar métricas de produtividade é restrita a administradores.');
                } else {
                  setZerarTargetOperadorId('todos');
                  setShowZerarModal(true);
                }
              }}
              className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-amber-600/20 text-[#F7EFE5] hover:text-amber-300 border border-[rgba(230,215,195,0.2)] hover:border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Zerar métricas de produtividade (Exclusivo para Administrador)"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              <span>Zerar Métricas</span>
              {currentSupervisor?.role !== 'administrador' && (
                <Lock className="w-3 h-3 text-[#B8A898] ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => fetchMetricasProdutividade()}
              className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Atualizar dados de bipes e produtividade"
            >
              <Activity className="w-3.5 h-3.5 text-[#E08B2B]" />
              <span>Atualizar Bipes</span>
            </button>
          </div>
        </div>

        {/* Diretriz Operacional / Aviso Obrigatório */}
        <div className="mx-4 my-3 px-3.5 py-2.5 rounded-[8px] bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-[#F7EFE5]">
          <Info className="w-4 h-4 text-[#E08B2B] shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong className="text-[#E08B2B]">Diretriz de Monitoramento:</strong> O tempo entre confirmações não representa necessariamente tempo parado.
          </div>
        </div>

        {/* Filters Bar */}
        <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-[#1D101D] border-y border-[rgba(230,215,195,0.15)] text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'todos', label: `Todos (${metricasProdutividade.length})` },
              { id: 'operando', label: 'Operando' },
              { id: 'em_pausa', label: `Em Pausa (${ativasHoje.length})` },
              { id: 'com_confirmacoes', label: 'Com Confirmações' }
            ] as const).map((filtro) => (
              <button
                key={filtro.id}
                type="button"
                onClick={() => setFiltroMediaBipesStatus(filtro.id)}
                className={`min-h-[34px] px-3 py-2 rounded-[6px] whitespace-nowrap font-semibold transition-colors cursor-pointer ${
                  filtroMediaBipesStatus === filtro.id
                    ? 'bg-[#E08B2B] text-[#140C14]'
                    : 'text-[#D4C3B3] hover:bg-[#1A0E1A] hover:text-[#F7EFE5]'
                }`}
              >
                {filtro.label}
              </button>
            ))}
          </div>

          <div
            aria-hidden="true"
            className="hidden xl:block h-6 border-l border-[rgba(230,215,195,0.2)]"
          />

          <select
            aria-label="Ordenar colaboradores"
            value={sortMediaBipes}
            onChange={(e) => setSortMediaBipes(e.target.value as any)}
            className="w-full sm:w-auto min-h-[34px] min-w-0 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-3 py-2 text-xs text-[#F7EFE5]"
          >
            <option value="lotes">Ordenar por: Mais Lotes Bipados</option>
            <option value="tempo_decorrido">Ordenar por: Maior Tempo Desde o Último Bipe</option>
            <option value="media">Ordenar por: Ritmo Médio (Mais Rápido)</option>
            <option value="nome">Ordenar por: Nome (A-Z)</option>
          </select>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#D4C3B3] pointer-events-none" />
            <input
              type="text"
              aria-label="Buscar separador por nome"
              placeholder="Buscar separador por nome..."
              value={searchMediaBipes}
              onChange={(e) => setSearchMediaBipes(e.target.value)}
              className="w-full min-h-[34px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] pl-9 pr-3 py-2 text-xs text-[#F7EFE5] placeholder:text-[#B8A898]"
            />
          </div>
        </div>

        {/* Records Table: 7 Observable Columns */}
        <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="sticky top-0 z-10 bg-[#1D101D] text-[#D4C3B3] font-semibold border-b border-[rgba(230,215,195,0.15)] text-xs uppercase tracking-wider backdrop-blur-md shadow-sm">
              <tr>
                <th className="px-4 py-3">Separador</th>
                <th className="px-4 py-3">Produção Registrada</th>
                <th className="px-4 py-3">Ritmo Médio entre Bipes</th>
                <th className="px-4 py-3">Tempo desde Última Confirmação</th>
                <th className="px-4 py-3">Situação Atual</th>
                <th className="px-4 py-3">Última Confirmação</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(230,215,195,0.06)] font-normal text-sm">
              {filteredMediaBipesList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#D4C3B3] text-sm">
                    Nenhum separador encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredMediaBipesList.map((m) => {
                  const isPaused = emPausaIds.has(m.operadorId);
                  const pauseRecord = ativasHoje.find(t => t.separador_id === m.operadorId);
                  const statusInfo = getOperadorAtividadeStatus(m, isPaused);

                  const temBipes = (m.totalLotesHoje || 0) > 0;
                  const temMultiplosBipes = (m.totalLotesHoje || 0) > 1;

                  return (
                    <tr key={m.operadorId} className="hover:bg-[#2C192C]/70 transition-colors">
                      {/* 1. Separador */}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-[8px] bg-[#2E1C2E] border border-[rgba(230,215,195,0.2)] flex items-center justify-center text-xs font-bold text-[#E08B2B] shrink-0 shadow-sm">
                            {m.nomeOperador.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-semibold text-[#F7EFE5] text-sm leading-tight block">
                              {formatNormalName(m.nomeOperador)}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 2. Produção Registrada (Lotes, Caixas, Itens) */}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono font-bold text-base text-[#F7EFE5]">
                              {m.totalLotesHoje || 0}
                            </span>
                            <span className="text-xs text-[#D4C3B3]">
                              {m.totalLotesHoje === 1 ? 'lote' : 'lotes'}
                            </span>
                          </div>
                         
                        </div>
                      </td>

                      {/* 3. Ritmo Médio entre Bipes (Informativo / Descritivo) */}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {!temBipes ? (
                          <span className="text-sm text-[#B8A898]">—</span>
                        ) : !temMultiplosBipes ? (
                          <span className="text-xs text-[#B8A898] italic">1º lote (sem intervalo)</span>
                        ) : m.intervalosConsiderados === 0 ? (
                          <span className="text-xs text-[#B8A898] italic">{m.totalLotesHoje} lotes — sem intervalos válidos para a média</span>
                        ) : (
                          <div>
                            <span className="font-mono font-bold text-sm text-[#E08B2B]">
                              {formatDurationStandard(m.mediaIntervaloMinutos)}
                            </span>
                         
                          </div>
                        )}
                      </td>

                      {/* 4. Tempo desde a Última Confirmação (Ao Vivo com Descontos) */}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {!temBipes ? (
                          <span className="text-sm text-[#B8A898]">—</span>
                        ) : m.atividadeEncerrada ? (
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-400">
                              {formatDurationStandard(statusInfo.elapsedSinceLastBipMin)}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-300 font-medium px-1.5 py-0.5 rounded bg-slate-500/15 border border-slate-500/30">
                              encerrado
                            </span>
                          </div>
                        ) : isPaused ? (
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-amber-300">
                              {formatDurationStandard(statusInfo.elapsedSinceLastBipMin)}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 font-medium px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                              em pausa
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className={`font-mono font-bold text-sm ${statusInfo.isLiveRunning ? 'text-[#F7EFE5]' : 'text-[#D4C3B3]'}`}>
                              {formatDurationStandard(statusInfo.elapsedSinceLastBipMin)}
                            </span>
                              </div>
  )}
                      </td>

                      {/* 5. Situação Atual */}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {m.atividadeEncerrada ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-slate-500/15 border border-slate-500/30 text-slate-300 text-xs font-semibold">
                              <span className="w-2 h-2 rounded-full bg-slate-400" />
                              Atividade encerrada
                            </span>
                            <span className="text-[11px] text-[#B8A898]">
                              {m.atividadeEncerradaEm ? `Às ${formatTimeSP(m.atividadeEncerradaEm)}` : ''}
                              {m.atividadeEncerradaPor ? ` por ${m.atividadeEncerradaPor}` : ''}
                            </span>
                          </div>
                        ) : isPaused ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">
                            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                            Em Pausa ({pauseRecord?.tipo || 'Intervalo'})
                          </span>
                        ) : !temBipes ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.12)] text-[#B8A898] text-xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#B8A898]/40" />
                            Sem confirmações hoje
                          </span>
                        ) : !temMultiplosBipes ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                            1ª confirmação registrada
                          </span>
                        ) : (
                          <div className="flex flex-col gap-0.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
                              <span className="w-2 h-2 rounded-full bg-emerald-400" />
                              Em operação
                            </span>
                           
                          </div>
                        )}
                      </td>

                      {/* 6. Última Confirmação */}
                      <td className="px-4 py-2.5 whitespace-nowrap font-mono text-sm">
                        {m.ultimoBipTimestamp ? (
                          <div>
                            <span className="font-bold text-[#F7EFE5]">
                              {formatTimeDisplay(m.ultimoBipTimestamp)}
                            </span>
                           
                          </div>
                        ) : (
                          <span className="text-xs text-[#B8A898] italic font-sans">Nenhuma confirmação hoje</span>
                        )}
                      </td>

                      {/* 7. Ações (Encerrar Atividade) */}
                      <td className="px-4 py-2.5 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">

                          {m.atividadeEncerrada ? (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-[#B8A898] text-xs font-semibold"
                              title="Atividade deste colaborador já está encerrada hoje. A ociosidade está congelada e será reaberta no próximo bipe."
                            >
                              <Lock className="w-3 h-3 text-[#B8A898]" />
                              <span>Encerrada</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                requireAdminAuth(() => {
                                  setClosingSeparador(m);
                                }, 'Apenas líderes e supervisores podem encerrar a atividade de separadores.');
                              }}
                              aria-label="Encerrar atividade do separador"
                              title="Encerrar atividade do separador para impedir aumento da ociosidade"
                              className="inline-flex items-center justify-center w-8 h-8 rounded-[6px] bg-[#2E1C2E] hover:bg-rose-500/20 text-[#D4C3B3] border border-[rgba(230,215,195,0.2)] hover:border-rose-500/35 transition-colors cursor-pointer"
                            >
                              <PowerOff className="w-3.5 h-3.5 text-rose-400" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>


      </div>

      {/* History & Detailed Records: 2 Abas (Pausas e Saídas vs Histórico de Bipes) */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] shadow-xl overflow-hidden">
        {/* Navigation Tabs Header */}
        <div className="border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] px-4 pt-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTabHistorico('pausas')}
              className={`px-4 py-2.5 rounded-t-[8px] font-bold text-xs flex items-center gap-2 border-t border-x transition-all cursor-pointer ${
                activeTabHistorico === 'pausas'
                  ? 'bg-[#231523] text-[#E08B2B] border-[rgba(230,215,195,0.2)] border-b-transparent shadow-sm'
                  : 'bg-transparent text-[#D4C3B3] hover:text-[#F7EFE5] border-transparent'
              }`}
            >
              <History className="w-4 h-4" />
              <span>Pausas e Saídas</span>
              <span className="px-1.5 py-0.5 rounded-full bg-[#1A0E1A] text-[#D4C3B3] text-[10px] font-mono">
                {filteredRecords.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTabHistorico('bipes')}
              className={`px-4 py-2.5 rounded-t-[8px] font-bold text-xs flex items-center gap-2 border-t border-x transition-all cursor-pointer ${
                activeTabHistorico === 'bipes'
                  ? 'bg-[#231523] text-[#E08B2B] border-[rgba(230,215,195,0.2)] border-b-transparent shadow-sm'
                  : 'bg-transparent text-[#D4C3B3] hover:text-[#F7EFE5] border-transparent'
              }`}
            >
              <Activity className="w-4 h-4" />
              <span>Histórico de Bipes</span>
              {relatorioBipes?.totalLotesGeral !== undefined && relatorioBipes.totalLotesGeral > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#E08B2B]/20 text-[#E08B2B] text-[10px] font-mono font-bold">
                  {relatorioBipes.totalLotesGeral} lotes
                </span>
              )}
            </button>
          </div>

          {/* Quick Actions Right Side */}
          {activeTabHistorico === 'pausas' ? (
            <div className="flex items-center gap-2 pb-2">
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Exportar planilha Excel do Tempo Ocioso de Pausas"
              >
                <Download className="w-3.5 h-3.5 text-[#E08B2B]" />
                <span>Exportar Excel</span>
              </button>

              <button
                type="button"
                onClick={handleExportPausasCsv}
                disabled={isExportingPausasCsv}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                title="Exportar dados filtrados de Pausas e Saídas em formato CSV (UTF-8)"
              >
                {isExportingPausasCsv ? (
                  <RefreshCw className="w-3.5 h-3.5 text-[#E08B2B] animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-[#E08B2B]" />
                )}
                <span>{isExportingPausasCsv ? 'Exportando CSV...' : 'Exportar CSV'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  requireAdminAuth(() => {
                    setShowManualModal(true);
                  }, 'Apenas administradores e autorizados podem criar registros manuais de tempo ocioso.');
                }}
                className="px-3 py-1.5 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] text-[#140C14] text-xs font-bold flex items-center gap-1.5 shadow-md shadow-[#E08B2B]/20 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Novo Registro</span>
                {!hasFullAdminPrivilege && (
                  <span title="Requer permissão de administrador">
                    <Lock className="w-3 h-3 text-[#140C14] ml-0.5" />
                  </span>
                )}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 pb-2">
              <button
                type="button"
                onClick={loadHistoricoBipes}
                disabled={isLoadingBipes}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                title="Atualizar dados de bipes e intervalos"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#E08B2B] ${isLoadingBipes ? 'animate-spin' : ''}`} />
                <span>{isLoadingBipes ? 'Atualizando...' : 'Atualizar'}</span>
              </button>

              <button
                type="button"
                onClick={handleExportHistoricoBipesExcel}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Exportar Excel com Resumo por Separador e Picklists por Lote"
              >
                <Download className="w-3.5 h-3.5 text-[#E08B2B]" />
                <span>Exportar Excel</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportHistoricoBipesCsv()}
                disabled={isExportingBipesCsv}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                title="Exportar dados filtrados do Histórico de Bipes em formato CSV (UTF-8)"
              >
                {isExportingBipesCsv ? (
                  <RefreshCw className="w-3.5 h-3.5 text-[#E08B2B] animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-[#E08B2B]" />
                )}
                <span>{isExportingBipesCsv ? 'Exportando CSV...' : 'Exportar CSV'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportHistoricoBipesCsv(true)}
                disabled={isExportingBipesCsv}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                title="Exportar todos os lotes do período com total, média, maior e menor picklist"
              >
                {isExportingBipesCsv ? (
                  <RefreshCw className="w-3.5 h-3.5 text-[#E08B2B] animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-[#E08B2B]" />
                )}
                <span>{isExportingBipesCsv ? 'Exportando CSV...' : 'CSV por lote'}</span>
              </button>

              {/* Botão "Excluir métricas antigas" - Apenas para cargos de maior nível (Nível 3 / Administrador) */}
              {isMasterHighestLevel && (
                <button
                  type="button"
                  onClick={() => setShowExcluirAntigasModal(true)}
                  className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-rose-950/40 text-rose-300 hover:text-rose-200 border border-rose-500/35 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                  title="Excluir métricas de produtividade e intervalos anteriores a uma data de corte específica"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  <span>Excluir métricas antigas</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Conteúdo da Aba 1: Pausas e Saídas */}
        {activeTabHistorico === 'pausas' && (
          <div>
            {/* Filters Bar */}
            <div className="p-3.5 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] flex flex-wrap items-center gap-2.5 text-xs">
              {/* Filter Data Selector */}
              <div className="flex flex-wrap items-center gap-1 bg-[#1A0E1A] p-1 rounded-[6px] border border-[rgba(230,215,195,0.15)] w-full xl:w-auto">
                <button
                  type="button"
                  onClick={() => setFiltroData('hoje')}
                  className={`px-2.5 py-1 rounded-[4px] font-semibold transition-all cursor-pointer ${
                    filtroData === 'hoje'
                      ? 'bg-[#E08B2B] text-[#140C14] font-bold'
                      : 'text-[#D4C3B3] hover:text-[#F7EFE5]'
                  }`}
                >
                  Hoje
                </button>
              
                <button
                  type="button"
                  onClick={() => setFiltroData('custom')}
                  className={`px-2.5 py-1 rounded-[4px] font-semibold transition-all cursor-pointer ${
                    filtroData === 'custom'
                      ? 'bg-[#E08B2B] text-[#140C14] font-bold'
                      : 'text-[#D4C3B3] hover:text-[#F7EFE5]'
                  }`}
                >
                  Data Específica
                </button>
              </div>

              {filtroData === 'custom' && (
                <input
                  type="date"
                  value={customDataInicio}
                  onChange={(e) => setCustomDataInicio(e.target.value)}
                  className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-2.5 py-1 text-xs text-[#F7EFE5] font-mono"
                />
              )}

              {/* Filter Separador */}
              <select
                value={filtroSeparador}
                onChange={(e) => setFiltroSeparador(e.target.value)}
                className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-2.5 py-1 text-xs text-[#F7EFE5]"
              >
                <option value="todos">Todos Colaboradores</option>
                {activeSeparadores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatNormalName(s.nome)}
                  </option>
                ))}
              </select>

              {/* Filter Tipo */}
              <select
                value={filtroTipo}
                onChange={(e) => setFiltroTipo(e.target.value)}
                className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-2.5 py-1 text-xs text-[#F7EFE5]"
              >
                <option value="todos">Todos os Motivos</option>
                {TIPOS_PAUSA.map((t) => (
                  <option key={t.tipo} value={t.tipo}>
                    {t.tipo} ({t.toleranciaMinutos}m)
                  </option>
                ))}
              </select>

              {/* Filter Status */}
              <select
                value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value as any)}
                className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-2.5 py-1 text-xs text-[#F7EFE5]"
              >
                <option value="todos">Status: Todos</option>
                <option value="em_andamento">Em Andamento</option>
                <option value="finalizado">Finalizados</option>
              </select>

              {/* Search Input */}
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#D4C3B3]" />
                <input
                  type="text"
                  placeholder="Buscar por colaborador ou motivo..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] pl-8 pr-3 py-1 text-xs text-[#F7EFE5] placeholder:text-[#B8A898]"
                />
              </div>
            </div>

            {/* Records Table */}
            <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#1D101D] text-[#D4C3B3] font-semibold border-b border-[rgba(230,215,195,0.15)] uppercase tracking-wider text-[10px] backdrop-blur-md shadow-sm">
                  <tr>
                    <th className="px-3.5 py-2.5">Data</th>
                    <th className="px-3.5 py-2.5">Colaborador</th>
                    <th className="px-3.5 py-2.5">Motivo / Tipo</th>
                    <th className="px-3.5 py-2.5">Início</th>
                    <th className="px-3.5 py-2.5">Retorno / Fim</th>
                    <th className="px-3.5 py-2.5">Duração Real</th>
                    <th className="px-3.5 py-2.5">Tolerância</th>
                    <th className="px-3.5 py-2.5">Ociosidade (Excedente)</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(230,215,195,0.08)] font-medium">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-[#D4C3B3]">
                        Nenhum registro encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((t) => {
                      const tipoConf = TIPOS_PAUSA.find(p => p.tipo === t.tipo) || TIPOS_PAUSA[0];
                      const Icon = tipoConf.icon;
                      const tol = getToleranciaMinutos(t.tipo);
                      const duracao = t.duracao_minutos !== undefined ? t.duracao_minutos : null;
                      const ocioso = getMinutosOciososEfetivos(t);
                      const stats = tempoAcumuladoPorSeparador.get(t.separador_id);

                      return (
                        <tr key={t.id} className="hover:bg-[#2C192C] transition-colors">
                          <td className="px-3.5 py-2.5 font-mono text-[#D4C3B3] whitespace-nowrap">
                            {t.data}
                          </td>
                          <td className="px-3.5 py-2.5 font-bold text-[#F7EFE5] whitespace-nowrap">
                            <div className="flex flex-col">
                              <span>{formatNormalName(t.separador_nome)}</span>
                              <span className="text-[10px] text-[#D4C3B3] font-normal">
                                {stats?.minutosOciososEfetivos ? (
                                  <span className="text-[#E08B2B] font-mono font-semibold">
                                    Total excedente: {formatDurationFriendly(stats.minutosOciososEfetivos)}
                                  </span>
                                ) : (
                                  'Sem ociosidade excedente'
                                )}
                              </span>
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] font-semibold ${tipoConf.bg} ${tipoConf.color} border ${tipoConf.border}`}>
                              <Icon className="w-3 h-3" />
                              <span>{t.tipo}</span>
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[#F7EFE5] whitespace-nowrap">
                            {formatTimeDisplay(t.hora_inicio)}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[#F7EFE5] whitespace-nowrap">
                            {t.hora_fim ? (
                              formatTimeDisplay(t.hora_fim)
                            ) : (
                              <span className="text-[#E08B2B] font-semibold italic">Em curso</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-bold whitespace-nowrap">
                            {duracao !== null ? (
                              <span className={`${duracao > tol ? 'text-rose-400' : 'text-[#F7EFE5]'}`}>
                                {formatDurationFriendly(duracao)}
                              </span>
                            ) : (
                              <span className="text-[#E08B2B]">Calculando...</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[#D4C3B3] whitespace-nowrap">
                            {tol} min
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-bold whitespace-nowrap">
                            {duracao !== null ? (
                              ocioso === 0 ? (
                                <span className="text-emerald-400 font-semibold text-[11px]">
                                  0 min (Dentro da tolerância)
                                </span>
                              ) : (
                                <span className="text-rose-400 font-bold text-[11px]">
                                  +{ocioso} min excedente
                                </span>
                              )
                            ) : (
                              <span className="text-[#B8A898]">—</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            {t.status === 'em_andamento' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/35 text-[10px] font-bold">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#E08B2B] animate-ping" />
                                EM PAUSA
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                FINALIZADO
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              {t.status === 'em_andamento' && (
                                <button
                                  type="button"
                                  onClick={() => setFinishingRecord(t)}
                                  className="p-1 rounded-[6px] bg-[#E08B2B]/20 hover:bg-[#E08B2B] text-[#E08B2B] hover:text-[#140C14] transition-colors cursor-pointer"
                                  title="Registrar Retorno"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  requireAdminAuth(() => {
                                    setEditingRecord(t);
                                  }, 'Apenas administradores e autorizados podem editar horários e dados de tempo ocioso.');
                                }}
                                className="p-1 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-sky-400 border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
                                title="Editar Registro (Requer autorização)"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  requireAdminAuth(() => {
                                    setDeletingRecord(t);
                                  }, 'Apenas administradores e autorizados podem excluir registros de tempo ocioso.');
                                }}
                                className="p-1 rounded-[6px] bg-[#2E1C2E] hover:bg-rose-500/20 text-[#D4C3B3] hover:text-rose-400 border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
                                title="Excluir Registro (Requer autorização)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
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

        {/* Conteúdo da Aba 2: Histórico de Bipes (Média entre bipes e tempo ocioso por período) */}
        {activeTabHistorico === 'bipes' && (
          <div>
            {/* Filters Bar Exclusivo do Histórico de Bipes */}
            <div className="p-3.5 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] space-y-2.5 text-xs">
              {/* Seletores de Período Pré-definidos */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#D4C3B3] font-semibold mr-1">Período:</span>
                {(
                  [
                    { id: 'hoje', label: 'Hoje' },
                    { id: 'ontem', label: 'Ontem' },
                    { id: 'esta_semana', label: 'Esta Semana' },
                    { id: 'semana_anterior', label: 'Semana Anterior' },
                    { id: 'este_mes', label: 'Este Mês' },
                    { id: 'mes_anterior', label: 'Mês Anterior' },
                    { id: 'data_especifica', label: 'Data Específica' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPeriodoBipes(p.id)}
                    className={`px-2.5 py-1 rounded-[5px] font-semibold transition-all cursor-pointer ${
                      periodoBipes === p.id
                        ? 'bg-[#E08B2B] text-[#140C14] font-bold shadow-sm'
                        : 'bg-[#1A0E1A] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.12)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Controles de Datas Customizadas e Filtros de Separador */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-[rgba(230,215,195,0.08)]">
                {periodoBipes === 'data_especifica' && (
                  <div className="flex items-center gap-1.5 bg-[#1A0E1A] px-2.5 py-1 rounded-[6px] border border-[rgba(230,215,195,0.2)]">
                    <Calendar className="w-3.5 h-3.5 text-[#E08B2B]" />
                    <span className="text-[11px] text-[#D4C3B3]">Data:</span>
                    <input
                      type="date"
                      value={customDataBipes}
                      onChange={(e) => setCustomDataBipes(e.target.value)}
                      className="bg-transparent text-xs text-[#F7EFE5] font-mono focus:outline-none"
                    />
                  </div>
                )}

                {periodoBipes === 'personalizado' && (
                  <div className="flex items-center gap-2 bg-[#1A0E1A] px-2.5 py-1 rounded-[6px] border border-[rgba(230,215,195,0.2)]">
                    <Calendar className="w-3.5 h-3.5 text-[#E08B2B]" />
                    <span className="text-[11px] text-[#D4C3B3]">De:</span>
                    <input
                      type="date"
                      value={customInicioBipes}
                      onChange={(e) => setCustomInicioBipes(e.target.value)}
                      className="bg-transparent text-xs text-[#F7EFE5] font-mono focus:outline-none"
                    />
                    <span className="text-[11px] text-[#D4C3B3]">até:</span>
                    <input
                      type="date"
                      value={customFimBipes}
                      onChange={(e) => setCustomFimBipes(e.target.value)}
                      className="bg-transparent text-xs text-[#F7EFE5] font-mono focus:outline-none"
                    />
                  </div>
                )}

                {/* Filtro Separador */}
                <select
                  value={filtroSeparadorBipes}
                  onChange={(e) => setFiltroSeparadorBipes(e.target.value)}
                  className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-2.5 py-1 text-xs text-[#F7EFE5]"
                >
                  <option value="todos">Todos os Separadores</option>
                  {activeSeparadores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatNormalName(s.nome)}
                    </option>
                  ))}
                </select>

                {/* Busca por Nome */}
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#D4C3B3]" />
                  <input
                    type="text"
                    placeholder="Buscar separador no histórico..."
                    value={searchBipes}
                    onChange={(e) => setSearchBipes(e.target.value)}
                    className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] pl-8 pr-3 py-1 text-xs text-[#F7EFE5] placeholder:text-[#B8A898]"
                  />
                </div>
              </div>
            </div>

            {/* Resumo Consolidado do Período */}
            {effectiveRelatorioBipes && (
              <div className="px-4 py-2.5 bg-[#1A0E1A] border-b border-[rgba(230,215,195,0.12)] flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-2 px-3 py-1 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)]">
                  <span className="text-[11px] text-[#D4C3B3]">Período Ativo:</span>
                  <span className="font-semibold text-xs text-[#E08B2B]">
                    {effectiveRelatorioBipes.periodoLabel}
                  </span>
                </div>

                <div className="flex items-center gap-2 px-3 py-1 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)]">
                  <span className="text-[11px] text-[#D4C3B3]">Lotes Bipados:</span>
                  <span className="font-mono font-bold text-xs text-[#F7EFE5]">
                    {effectiveRelatorioBipes.totalLotesGeral}
                  </span>
                </div>

                <div className="flex items-center gap-2 px-3 py-1 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)]">
                  <span className="text-[11px] text-[#D4C3B3]">Intervalos Válidos:</span>
                  <span className="font-mono font-bold text-xs text-[#F7EFE5]">
                    {effectiveRelatorioBipes.totalIntervalosValidosGeral}
                  </span>
                </div>

                <div className="flex items-center gap-2 px-3 py-1 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)]">
                  <span className="text-[11px] text-[#D4C3B3]">Média Geral Ponderada:</span>
                  <span className="font-mono font-bold text-xs text-[#E08B2B]">
                    {effectiveRelatorioBipes.mediaGeralFormatada}
                  </span>
                </div>

              </div>
            )}

            {/* Aviso de diretriz */}
            <div className="px-4 py-2 bg-[#1A0E1A]/80 border-b border-[rgba(230,215,195,0.08)] flex items-center gap-2 text-xs text-[#D4C3B3]">
              <Info className="w-3.5 h-3.5 text-[#E08B2B] shrink-0" />
            <span className="text-white">
                <strong className="text-white">Diretriz:</strong> O tempo entre confirmações não representa necessariamente tempo parado.
  </span>
</div>

            {/* Tabela do Resumo por Separador com Detalhamento de Intervalos */}
            <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
              {isLoadingBipes ? (
                <div className="py-16 text-center text-[#D4C3B3] flex flex-col items-center justify-center gap-3">
                  <RefreshCw className="w-6 h-6 text-[#E08B2B] animate-spin" />
                  <span className="text-sm">Consultando histórico de bipes e calculando intervalos...</span>
                </div>
              ) : filteredSeparadoresBipes.length === 0 ? (
                <div className="py-12 text-center text-[#D4C3B3]">
                  <p className="text-sm">Nenhum registro de bipes encontrado para os filtros selecionados.</p>
                  <p className="text-xs text-[#B8A898] mt-1">
                    Os bipes são registrados automaticamente a cada confirmação de lote pelos separadores.
                  </p>
                </div>
              ) : (
                <table className="w-full table-fixed text-left text-xs border-collapse">
                  <colgroup>
                    <col style={{ width: '30%' }} />
                    <col style={{ width: '18%' }} />
                    <col style={{ width: '16%' }} />
                    <col style={{ width: '18%' }} />
                    <col style={{ width: '18%' }} />
                  </colgroup>
                  <thead className="sticky top-0 z-10 bg-[#1D101D] text-[#D4C3B3] font-semibold border-b border-[rgba(230,215,195,0.15)] text-[11px] uppercase tracking-wider backdrop-blur-md shadow-sm">
                    <tr>
                      <th className="px-2 py-3">Separador</th>
                      <th className="px-2 py-3">Produção Registrada</th>
                      <th className="px-2 py-3">Intervalos Válidos</th>
                      <th className="px-2 py-3">Ritmo Médio</th>
                      <th className="px-2 py-3 text-right">Detalhamento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[rgba(230,215,195,0.06)] font-normal text-sm">
                    {filteredSeparadoresBipes.map((sep) => {
                      const isExpanded = expandedSeparadorBipesIds.has(sep.operadorId);
                      const totalIntervalos = sep.intervalos.length;

                      return (
                        <React.Fragment key={sep.operadorId}>
                          {/* Linha Principal de Resumo do Separador */}
                          <tr className={`transition-colors ${isExpanded ? 'bg-[#2A182A]' : 'hover:bg-[#2C192C]/70'}`}>
                            {/* 1. Separador */}
                            <td className="px-2 py-3 whitespace-normal break-words align-top">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-[7px] bg-[#2E1C2E] border border-[rgba(230,215,195,0.2)] flex items-center justify-center text-xs font-bold text-[#E08B2B] shrink-0 shadow-sm">
                                  {sep.nomeOperador.charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <span className="font-semibold text-[#F7EFE5] text-xs leading-tight block truncate" title={sep.nomeOperador}>
                                    {formatNormalName(sep.nomeOperador)}
                                  </span>
                                  <span className="text-[11px] text-[#B8A898] block mt-0.5">
                                    {sep.diasComAtividade} {sep.diasComAtividade === 1 ? 'dia ativo' : 'dias ativos'}
                                  </span>
                                </div>
                              </div>
                            </td>

                            {/* 2. Produção Registrada */}
                            <td className="px-2 py-3 whitespace-normal break-words align-top">
                              <div className="flex flex-col">
                                <div className="flex items-baseline gap-1">
                                  <span className="font-mono font-bold text-sm text-[#F7EFE5]">
                                    {sep.totalLotes}
                                  </span>
                                  <span className="text-xs text-[#D4C3B3]">
                                    {sep.totalLotes === 1 ? 'lote' : 'lotes'}
                                  </span>
                                </div>
                              </div>
                            </td>

                            {/* 3. Intervalos Válidos */}
                            <td className="px-2 py-3 whitespace-normal break-words align-top">
                              <div className="flex items-baseline gap-1">
                                <span className="font-mono font-bold text-sm text-[#F7EFE5]">
                                  {sep.totalIntervalosValidos}
                                </span>
                                <span className="text-xs text-[#D4C3B3]">
                                  {sep.totalIntervalosValidos === 1 ? 'int.' : 'int.'}
                                </span>
                              </div>
                            </td>

                            {/* 4. Ritmo Médio entre Bipes no Período */}
                            <td className="px-2 py-3 whitespace-normal break-words align-top">
                              {sep.totalLotes === 0 ? (
                                <span className="text-xs text-[#B8A898]">—</span>
                              ) : sep.totalLotes === 1 || sep.totalIntervalosValidos === 0 ? (
                                <span className="text-[11px] text-[#B8A898] italic">Dados insuficientes</span>
                              ) : (
                                <span className="font-mono font-bold text-xs text-[#E08B2B]">
                                  {sep.mediaIntervaloFormatada}
                                </span>
                              )}
                            </td>

                            {/* 5. Ação: Detalhamento */}
                            <td className="px-2 py-3 whitespace-normal break-words align-top text-right">
                              <button
                                type="button"
                                onClick={() => toggleExpandSeparadorBipes(sep.operadorId)}
                                className="px-2.5 py-1 rounded-[6px] bg-[#1A0E1A] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <span>{isExpanded ? 'Recolher' : `Ver ${totalIntervalos}`}</span>
                                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              </button>
                            </td>
                          </tr>

                          {/* Detalhamento Expandido dos Intervalos do Separador */}
                          {isExpanded && (
                            <tr>
                              <td colSpan={5} className="p-0 bg-[#1A0E1A]/95 border-b border-[rgba(230,215,195,0.15)]">
                                <div className="p-3 pl-6 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-[#E08B2B]">
                                        Detalhamento de Intervalos: {formatNormalName(sep.nomeOperador)}
                                      </span>
                                      <span className="text-[#B8A898]">
                                        ({sep.intervalos.length} intervalos registrados no período)
                                      </span>
                                    </div>
                                  </div>

                                  <div className="rounded-lg bg-white p-3 sm:p-4 text-[#2E1C2E] space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#77717C]">
                                      <span>Último lote confirmado no período</span>
                                      <span>{sep.ultimoLoteConfirmado ? new Date(sep.ultimoLoteConfirmado.confirmadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'Sem identificação de lote'}</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label="Picklists do mesmo lote">
                                      {[{ titulo: 'Maior picklist', valor: sep.ultimoLoteConfirmado?.maiorItens }, { titulo: 'Menor picklist', valor: sep.ultimoLoteConfirmado?.menorItens }].map(({ titulo, valor }) => (
                                        <div key={titulo} className="rounded-md border border-[#E8E4E8] bg-white px-4 py-3">
                                          <p className="text-xs font-semibold">{titulo}</p>
                                          <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{valor != null ? <>{valor.toLocaleString('pt-BR')} <span className="text-2xl">{valor === 1 ? 'item' : 'itens'}</span></> : '—'}</p>
                                          <p className="mt-1 text-[11px] text-[#77717C]">{sep.ultimoLoteConfirmado ? (valor == null ? 'Quantidade de itens indisponível' : sep.ultimoLoteConfirmado.quantidadePicklists === 1 ? 'Picklist única neste lote' : `${sep.ultimoLoteConfirmado.quantidadePicklists} picklists no mesmo lote`) : 'Disponível nas novas confirmações'}</p>
                                        </div>
                                      ))}
                                    </div>
                                    <p className="text-[11px] text-[#77717C]">Comparação por quantidade de itens dentro da mesma confirmação. Os cartões mudam a cada novo lote.</p>
                                    {(
                                      <details open className="rounded-md border border-[#E8E4E8] text-xs">
                                        <summary className="cursor-pointer px-3 py-2 font-medium">Histórico de lotes do período ({sep.lotesConfirmados?.length ?? 0})</summary><p className="px-3 pb-2 text-[11px] text-[#77717C]">Tempo bruto entre confirmações do mesmo dia, sem descontar pausas. Não representa ociosidade nem restaura intervalos excluídos.</p>
                                        <div className="max-h-56 overflow-auto">
                                          <table className="w-full min-w-[720px] text-left text-xs">
                                            <thead className="sticky top-0 bg-[#F5F3F4]"><tr><th className="p-3">Confirmação</th><th className="p-3">Picklists</th><th className="p-3">Total de itens</th><th className="p-3">Média por picklist</th><th className="p-3">Maior picklist</th><th className="p-3">Menor picklist</th><th className="p-3">Desde o lote anterior (bruto)</th></tr></thead>
                                            <tbody className="divide-y divide-[#EEE9ED]">{(sep.lotesConfirmados ?? []).map((lote, indice) => <tr key={lote.id}>
                                              <td className="p-3">{new Date(lote.confirmadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</td>
                                              <td className="p-3">{lote.quantidadePicklists}</td>
                                              <td className="p-3">{typeof lote.totalItens === 'number' && Number.isFinite(lote.totalItens) ? lote.totalItens.toLocaleString('pt-BR') : '—'}</td>
                                              <td className="p-3">{typeof lote.totalItens === 'number' && Number.isFinite(lote.totalItens) && Number.isFinite(lote.quantidadePicklists) && lote.quantidadePicklists > 0 ? (lote.totalItens / lote.quantidadePicklists).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '—'}</td>
                                              <td className="p-3 font-semibold tabular-nums">{typeof lote.maiorItens === 'number' && Number.isFinite(lote.maiorItens) ? `${lote.maiorItens.toLocaleString('pt-BR')} ${lote.maiorItens === 1 ? 'item' : 'itens'}` : '—'}</td>
                                              <td className="p-3 font-semibold tabular-nums">{typeof lote.menorItens === 'number' && Number.isFinite(lote.menorItens) ? `${lote.menorItens.toLocaleString('pt-BR')} ${lote.menorItens === 1 ? 'item' : 'itens'}` : '—'}</td>
                                            <td className="p-3 tabular-nums">{(() => {
                                                const anterior = sep.lotesConfirmados?.[indice + 1];
                                                if (!anterior) return '—';
                                                const inicio = new Date(anterior.confirmadoEm), fim = new Date(lote.confirmadoEm);
                                                const ms = fim.getTime() - inicio.getTime();
                                                if (!Number.isFinite(ms) || ms <= 0 || inicio.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) !== fim.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })) return '—';
                                                const segundos = Math.round(ms / 1000);
                                                return `${Math.floor(segundos / 60)} min ${segundos % 60} s`;
                                              })()}</td>
                                            </tr>)}{!(sep.lotesConfirmados?.length) && <tr><td colSpan={7} className="p-3 text-[#77717C]">Nenhum lote confirmado para este separador no período selecionado.</td></tr>}</tbody>
                                          </table>
                                        </div>
                                      </details>
                                    )}
                                  {sep.intervalos.length === 0 ? (
                                    <div className="w-full rounded-[8px] border border-[rgba(230,215,195,0.12)]">
                                      <div className="w-full p-4 text-[#77717C] bg-[#F5F3F4] whitespace-normal break-words">
                                        Nenhum intervalo encontrado para este separador no período.
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="w-full min-w-0 overflow-x-auto rounded-md border border-[#E8E4E8]">
                                      <table className="w-full min-w-[760px] table-fixed text-left text-xs bg-white text-[#2E1C2E]">
                                        <colgroup>
                                          <col style={{ width: '11%' }} />
                                          <col style={{ width: '13%' }} />
                                          <col style={{ width: '24%' }} />
                                          <col style={{ width: '12%' }} />
                                          <col style={{ width: '12%' }} />
                                          <col style={{ width: '14%' }} />
                                          <col style={{ width: '14%' }} />
                                        </colgroup>
                                        <thead className="bg-[#F5F3F4] text-[#2E1C2E] font-semibold text-[10px] uppercase">
                                          <tr>
                                            <th className="px-2 py-2 break-words">Data</th>
                                            <th className="px-2 py-2 break-words">Separador</th>
                                            <th className="px-2 py-2 break-words">Bipe anterior → seguinte</th>
                                            <th className="px-2 py-2 break-words">Tempo entre bipes</th>
                                            <th className="px-2 py-2 break-words">Pausas descontadas</th>
                                            <th className="px-2 py-2 break-words">Intervalo descontando pausas</th>
                                            <th className="px-2 py-2 break-words">Classificação</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#E8DED3]">
                                          {sep.intervalos.map((it) => (
                                            <tr key={it.id} className="hover:bg-[#F8F4EF]">
                                              <td className="px-2 py-2 align-top font-mono whitespace-normal break-words">
                                                {it.data}
                                              </td>
                                              <td className="px-2 py-2 align-top font-semibold whitespace-normal break-words">
                                                {formatNormalName(sep.nomeOperador)}
                                              </td>
                                              <td className="px-2 py-2 align-top font-mono whitespace-normal">
                                                <div className="flex flex-col gap-1 min-w-0">
                                                  <div className="flex flex-wrap items-center gap-1">
                                                    <span>{it.horarioBipeAnterior}</span>
                                                    <span>→</span>
                                                    <span className="font-bold">{it.horarioBipeSeguinte}</span>
                                                  </div>

                                                </div>
                                              </td>
                                              <td className="px-2 py-2 align-top font-mono whitespace-normal break-words">
                                                {it.tempoEntreBipesFormatado || it.intervaloFormatado}
                                              </td>
                                              <td className="px-2 py-2 align-top font-mono whitespace-normal break-words">
                                                {it.pausasDescontadasMs > 0 ? `-${it.pausasDescontadasFormatado}` : '0 min'}
                                              </td>
                                              <td className="px-2 py-2 align-top font-mono whitespace-normal break-words">
                                                {it.intervaloDescontadoFormatado || it.intervaloFormatado}
                                                {it.classificacao === 'pausa_prolongada' ? ' (pausa)' : ''}
                                              </td>
                                              <td className="px-2 py-2 align-top whitespace-normal break-words">
                                                <span
                                                  className={`inline-flex max-w-full items-start gap-1 px-2 py-1 rounded-[4px] text-[10px] whitespace-normal break-words ${
                                                    it.classificacao === 'valido'
                                                      ? 'bg-emerald-50 text-emerald-800'
                                                      : 'bg-amber-50 text-amber-800'
                                                  }`}
                                                  title={it.motivoClassificacao}
                                                >
                                                  {it.classificacao === 'valido' ? (
                                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                                  ) : (
                                                    <AlertCircle className="w-3 h-3 shrink-0" />
                                                  )}
                                                  <span className="min-w-0 break-words">
                                                    {it.classificacao === 'valido'
                                                      ? 'Válido para ritmo'
                                                      : it.classificacaoLabel}
                                                  </span>
                                                </span>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                    <p className="border-t border-[#EEE9ED] pt-3 text-[11px] text-[#77717C]">O intervalo entre bipes não representa, sozinho, o tempo de execução do lote nem o tempo ocioso.</p>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            
          </div>
        )}
      </div>

      {/* Admin Authorization Prompt Modal */}
      <AdminPromptModal
        isOpen={adminPromptOpen}
        onClose={() => {
          setAdminPromptOpen(false);
          setPendingAdminAction(null);
        }}
        onSuccess={() => {
          setIsAdminAuthorized(true);
          if (pendingAdminAction) {
            pendingAdminAction();
            setPendingAdminAction(null);
          }
        }}
        description={adminPromptDesc}
      />

      {/* Reusable Modals */}
      <TempoOciosoModals
        finishingRecord={finishingRecord}
        onCloseFinishing={() => setFinishingRecord(null)}
        onConfirmFinalizar={async (id, horaFim, obs) => {
          await finalizarTempoOcioso(id, obs, horaFim);
        }}
        deletingRecord={deletingRecord}
        onCloseDeleting={() => setDeletingRecord(null)}
        onConfirmDelete={async (id) => {
          await deleteTempoOcioso(id);
        }}
        showManualModal={showManualModal}
        onCloseManual={() => setShowManualModal(false)}
        onSaveManual={async (data) => {
          await addTempoOciosoManual(data);
        }}
        editingRecord={editingRecord}
        onCloseEditing={() => setEditingRecord(null)}
        onSaveEdit={async (id, updates) => {
          await updateTempoOcioso(id, updates);
        }}
        activeSeparadores={activeSeparadores}
      />

      {/* Modal de Confirmação de Encerramento de Atividade */}
      {closingSeparador && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="encerramento-titulo"
            className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[12px] shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto"
          >
            <div className="p-5 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between gap-3">
              <h3
                id="encerramento-titulo"
                className="flex items-center gap-2 text-[#F7EFE5] font-bold text-base"
              >
                <PowerOff className="w-5 h-5 shrink-0 text-rose-400" />
                Encerrar Atividade do Separador
              </h3>

              <button
                type="button"
                aria-label="Fechar janela"
               disabled={isSubmittingEncerramento || isZerandoMetricas}
                onClick={() => setClosingSeparador(null)}
                className="w-9 h-9 shrink-0 rounded-[6px] text-[#F7EFE5] hover:bg-[#2E1C2E] cursor-pointer disabled:opacity-50"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-5 text-sm text-[#F7EFE5]">
              <p className="leading-relaxed">
                Deseja confirmar o encerramento da jornada de{' '}
                <strong className="text-[#E08B2B]">
                  {formatNormalName(closingSeparador.nomeOperador)}
                </strong>?
              </p>

              <div className="bg-[#1A0E1A] p-4 rounded-[8px] border border-[rgba(230,215,195,0.15)] space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span>Horário do encerramento:</span>
                  <span className="font-mono font-semibold">
                    {getSaoPauloNow().timeShortStr} (Hoje)
                  </span>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span>Supervisor responsável:</span>
                  <span className="font-semibold">
                    {currentSupervisor?.name || 'Supervisor'}
                  </span>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span>Último bipe registrado:</span>
                  <span className="font-mono">
                    {closingSeparador.ultimoBipTimestamp
                      ? formatTimeDisplay(closingSeparador.ultimoBipTimestamp)
                      : 'Nenhum bipe hoje'}
                  </span>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 border-t border-[rgba(230,215,195,0.15)] pt-4">
                  <span>Tempo decorrido ativo até o encerramento:</span>
                  <span className="font-mono font-bold text-[#E08B2B]">
                    {(() => {
                      const status = getOperadorAtividadeStatus(closingSeparador);
                      return status.elapsedSinceLastBipMin > 0
                        ? formatDurationStandard(status.elapsedSinceLastBipMin)
                        : '0 min';
                    })()}
                  </span>
                </div>
              </div>

              <div className="bg-[#E08B2B]/10 border border-[#E08B2B]/30 p-4 rounded-[8px] text-sm text-[#F7EFE5] leading-relaxed">
                Ao encerrar, a contagem de tempo deste colaborador fica congelada
                neste horário. A produção e a média são preservadas.
                No próximo bipe, a atividade será reaberta automaticamente,
                sem contar o período em que esteve encerrada.
              </div>
{currentSupervisor?.role === 'administrador' && (
  <details className="border border-[#E08B2B]/30 rounded-[8px] bg-[#E08B2B]/5">
    <summary className="p-4 text-sm font-bold text-[#F7EFE5] cursor-pointer">
      Zerar métricas — somente administradores
    </summary>

    <form onSubmit={handleZerarMetricas} className="px-4 pb-4">
      <fieldset
        disabled={isZerandoMetricas || isSubmittingEncerramento}
        className="space-y-4 disabled:opacity-60"
      >
        <p className="text-sm text-[#F7EFE5] leading-relaxed">
          Reinicia os indicadores de tempo, lotes e ociosidade do
          período selecionado. Os bipes e picklists originais
          permanecem no sistema.
        </p>

        <label className="block text-sm text-[#F7EFE5]">
          <span className="block font-semibold mb-2">
            Colaboradores afetados
          </span>
          <select
            name="operadorId"
            defaultValue={closingSeparador.operadorId}
            required
            className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#F7EFE5] px-3 py-2.5"
          >
            <option value={closingSeparador.operadorId}>
              Somente {formatNormalName(closingSeparador.nomeOperador)}
            </option>
            <option value="todos">Todos os colaboradores</option>
          </select>
        </label>

        <label className="block text-sm text-[#F7EFE5]">
          <span className="block font-semibold mb-2">Período</span>
          <select
            name="periodo"
            defaultValue="hoje"
            required
            className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#F7EFE5] px-3 py-2.5"
          >
            <option value="hoje">Hoje</option>
            <option value="esta_semana">
              Esta semana — desde segunda-feira
            </option>
          </select>
        </label>

        <label className="block text-sm text-[#F7EFE5]">
          <span className="block font-semibold mb-2">
            Confirme sua senha de administrador
          </span>
          <input
            name="senha"
            type="password"
            autoComplete="current-password"
            required
            className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#F7EFE5] px-3 py-2.5"
          />
        </label>

        <label className="block text-sm text-[#F7EFE5]">
          <span className="block font-semibold mb-2">
            Digite ZERAR para confirmar
          </span>
          <input
            name="confirmacao"
            type="text"
            autoComplete="off"
            spellCheck={false}
            pattern="ZERAR"
            required
            className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#F7EFE5] px-3 py-2.5"
          />
        </label>

        <button
          type="submit"
          className="w-full rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] text-[#140C14] font-bold text-sm px-4 py-3 cursor-pointer"
        >
          {isZerandoMetricas
            ? 'Registrando zeragem...'
            : 'Zerar métricas do período'}
        </button>
      </fieldset>
    </form>
  </details>
)}
              {encerramentoFeedback && (
                <div
                  role="status"
                  className="p-4 rounded-[8px] border border-[rgba(230,215,195,0.2)] bg-[#1A0E1A] text-sm font-semibold leading-relaxed"
                >
                  {encerramentoFeedback.message}
                </div>
              )}
            </div>

            <div className="p-5 border-t border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setClosingSeparador(null)}
               disabled={isSubmittingEncerramento || isZerandoMetricas}
                className="px-4 py-2.5 rounded-[6px] bg-[#2E1C2E] text-[#F7EFE5] text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleConfirmEncerramento}
                disabled={isSubmittingEncerramento || isZerandoMetricas}
                className="px-4 py-2.5 rounded-[6px] bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isSubmittingEncerramento ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <PowerOff className="w-4 h-4" />
                )}
                {isSubmittingEncerramento
                  ? 'Salvando...'
                  : 'Confirmar Encerramento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Zeragem de Métricas de Produtividade (Exclusivo Administrador) */}
      <ZerarMetricasModal
        isOpen={showZerarModal}
        onClose={() => {
          setShowZerarModal(false);
          setZerarTargetOperadorId(undefined);
        }}
        activeSeparadores={activeSeparadores}
        initialColaboradorId={zerarTargetOperadorId}
        currentSupervisor={currentSupervisor}
        onSuccess={async () => {
          await fetchMetricasProdutividade();
          if (activeTabHistorico === 'bipes') {
            await loadHistoricoBipes();
          }
        }}
      />

      {/* Modal de Exclusão de Métricas Antigas (Exclusivo Cargos de Maior Nível / Administrador) */}
      <ExcluirMetricasAntigasModal
        isOpen={showExcluirAntigasModal}
        onClose={() => setShowExcluirAntigasModal(false)}
        currentSupervisor={currentSupervisor}
        onSuccess={async () => {
          await fetchMetricasProdutividade();
          if (activeTabHistorico === 'bipes') {
            await loadHistoricoBipes();
          }
        }}
      />
    </div>
  );
};
