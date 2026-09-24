import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { TipoTempoOcioso, TempoOcioso } from '../types';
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
  AlertCircle
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { TempoOciosoModals } from './TempoOciosoModals';
import { AdminPromptModal } from './AdminPromptModal';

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
  const parts = timeStr.trim().split(':');
  if (parts.length === 2) {
    return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:00`;
  }
  if (parts.length >= 3) {
    return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:${parts[2].padStart(2, '0')}`;
  }
  return timeStr;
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
    currentSupervisor
  } = useApp();

  // Admin Authorization State & Helpers
  const [isAdminAuthorized, setIsAdminAuthorized] = useState(false);
  const [adminPromptOpen, setAdminPromptOpen] = useState(false);
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);
  const [adminPromptDesc, setAdminPromptDesc] = useState<string>('Apenas administradores e autorizados podem alterar horários e personalizar registros.');

  const isDirectAdmin = currentSupervisor?.role === 'administrador' || (currentSupervisor?.cargo || '').toLowerCase().includes('administrador') || (currentSupervisor?.cargo || '').toLowerCase().includes('gerente');
  const hasFullAdminPrivilege = isDirectAdmin || isAdminAuthorized;

  const requireAdminAuth = (action: () => void, description?: string) => {
    if (hasFullAdminPrivilege) {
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

  // Modals state
  const [finishingRecord, setFinishingRecord] = useState<TempoOcioso | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<TempoOcioso | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<TempoOcioso | null>(null);

  // Filters State
  const todayStr = new Date().toISOString().split('T')[0];
  const [filtroData, setFiltroData] = useState<'hoje' | 'todos' | 'custom'>('hoje');
  const [customDataInicio, setCustomDataInicio] = useState<string>(todayStr);
  const [filtroSeparador, setFiltroSeparador] = useState<string>('todos');
  const [filtroTipo, setFiltroTipo] = useState<string>('todos');
  const [filtroStatus, setFiltroStatus] = useState<'todos' | 'em_andamento' | 'finalizado'>('todos');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Live timer tick for active pauses
  const [nowTime, setNowTime] = useState<number>(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Quick list of active separators
  const activeSeparadores = useMemo(() => {
    return separadores.filter(s => s.ativo).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [separadores]);

  // Currently active pauses (status === 'em_andamento')
  const ativasHoje = useMemo(() => {
    return temposOciosos.filter(t => t.status === 'em_andamento');
  }, [temposOciosos]);

  // Set of separador IDs currently in pause
  const emPausaIds = useMemo(() => {
    return new Set(ativasHoje.map(t => t.separador_id));
  }, [ativasHoje]);

  // Filtered records for history table
  const filteredRecords = useMemo(() => {
    return temposOciosos.filter(t => {
      if (filtroData === 'hoje' && t.data !== todayStr) return false;
      if (filtroData === 'custom' && t.data !== customDataInicio) return false;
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
      if (filtroData === 'hoje' && t.data !== todayStr) return false;
      if (filtroData === 'custom' && t.data !== customDataInicio) return false;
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

  // Calculate elapsed time info for active pauses
  const getElapsedInfo = (record: TempoOcioso) => {
    if (!record.hora_inicio) return { elapsedStr: '00:00', minutes: 0, isExceeded: false, excessMin: 0 };
    try {
      const parts = record.hora_inicio.split(':').map(Number);
      const h = parts[0] || 0;
      const m = parts[1] || 0;
      const s = parts[2] || 0;

      const dateBase = record.data || todayStr;
      const [year, month, day] = dateBase.split('-').map(Number);

      const startTime = new Date(year, month - 1, day, h, m, s).getTime();
      let diffMs = nowTime - startTime;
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
        <div className="lg:col-span-5 bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] p-4 shadow-xl flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-2.5 border-b border-[rgba(230,215,195,0.1)] mb-3.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
                  <Play className="w-3.5 h-3.5 fill-[#E08B2B]/40" />
                </div>
                <div>
                  <h3 className="font-bold text-[#F7EFE5] text-xs tracking-tight">Iniciar Pausa / Saída</h3>
                  <p className="text-[10px] text-[#D4C3B3]">Controle instantâneo em tempo real</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-[#D4C3B3] text-[11px] font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>{new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>

            <form onSubmit={handleIniciarPausa} className="space-y-3">
              {/* 1. Colaborador */}
              <div>
                <label className="block text-[10px] font-semibold text-[#D4C3B3] uppercase tracking-wider mb-1">
                  Colaborador
                </label>
                <div className="relative">
                  <select
                    value={selectedSeparadorId}
                    onChange={(e) => setSelectedSeparadorId(e.target.value)}
                    required
                    className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] hover:border-[rgba(230,215,195,0.35)] focus:border-[#E08B2B] rounded-[6px] px-3 py-2 text-xs text-[#F7EFE5] font-medium transition-all appearance-none cursor-pointer"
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

                <div className="grid grid-cols-3 gap-1.5">
                  {TIPOS_PAUSA.map((item) => {
                    const Icon = item.icon;
                    const isSelected = selectedTipo === item.tipo;
                    return (
                      <button
                        key={item.tipo}
                        type="button"
                        onClick={() => setSelectedTipo(item.tipo)}
                        className={`px-2 py-1.5 rounded-[6px] border text-left flex items-center justify-between gap-1 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#E08B2B]/20 border-[#E08B2B] text-[#F7EFE5] font-bold shadow-sm'
                            : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.15)] text-[#D4C3B3] hover:text-[#F7EFE5] hover:border-[rgba(230,215,195,0.3)]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Icon className={`w-3 h-3 shrink-0 ${isSelected ? 'text-[#E08B2B]' : 'text-[#D4C3B3]'}`} />
                          <span className="text-[11px] truncate">
                            {item.label}
                          </span>
                        </div>
                        <span className={`text-[9px] font-mono shrink-0 ${isSelected ? 'text-[#E08B2B] font-bold' : 'text-[#B8A898]'}`}>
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
                  className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-2.5 py-1.5 text-xs text-[#F7EFE5] placeholder:text-[#B8A898] transition-all"
                />
              </div>

              {/* 4. Retroactive start time toggle (Admin Only) */}
              <div className="pt-0.5">
                <div className="flex items-center justify-between bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[6px] px-2.5 py-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      if (!useCustomHoraInicio) {
                        requireAdminAuth(() => {
                          setUseCustomHoraInicio(true);
                        }, 'Apenas administradores e autorizados podem lançar saídas com horário retroativo.');
                      } else {
                        setUseCustomHoraInicio(false);
                      }
                    }}
                    className="text-[11px] text-[#D4C3B3] hover:text-[#F7EFE5] flex items-center gap-1.5 cursor-pointer select-none"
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
                className="w-full py-2.5 px-3 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] active:bg-[#C87A22] disabled:opacity-40 disabled:cursor-not-allowed text-[#140C14] font-bold text-xs tracking-wide flex items-center justify-center gap-1.5 shadow-md shadow-[#E08B2B]/20 transition-all cursor-pointer"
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
        <div className="lg:col-span-7 bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] p-4 shadow-xl flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-2.5 border-b border-[rgba(230,215,195,0.1)] mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
                  <Timer className="w-3.5 h-3.5 animate-spin" />
                </div>
                <div>
                  <h3 className="font-bold text-[#F7EFE5] text-xs">Painel Ao Vivo de Pausas</h3>
                  <p className="text-[10px] text-[#D4C3B3]">Colaboradores em intervalo ou ociosidade em andamento</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30 text-[11px] font-bold font-mono">
                {ativasHoje.length} em andamento
              </span>
            </div>

            {/* List of active cards */}
            {ativasHoje.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center">
                <div className="w-10 h-10 rounded-[8px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] flex items-center justify-center text-emerald-400 mb-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                </div>
                <h3 className="text-xs font-bold text-[#F7EFE5]">
                  Nenhum colaborador em pausa no momento
                </h3>
                <p className="text-[11px] text-[#D4C3B3] max-w-sm mt-0.5">
                  Todos os colaboradores ativos estão disponíveis e operando.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[360px] overflow-y-auto pr-1">
                {ativasHoje.map((item) => {
                  const tipoConf = TIPOS_PAUSA.find(p => p.tipo === item.tipo) || TIPOS_PAUSA[0];
                  const Icon = tipoConf.icon;
                  const elapsed = getElapsedInfo(item);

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

      {/* History & Detailed Records Table */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[12px] shadow-xl overflow-hidden">
        {/* Table Header & Controls */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#F7EFE5] flex items-center gap-2">
              <History className="w-4 h-4 text-[#E08B2B]" />
              <span>Histórico de Pausas e Tempo Ocioso</span>
            </h3>
            <p className="text-xs text-[#D4C3B3] mt-0.5">
              Visualização de saídas e intervalos com tolerâncias aplicadas (apenas excedentes geram ociosidade)
            </p>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportExcel}
              className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Exportar planilha Excel do Tempo Ocioso"
            >
              <Download className="w-3.5 h-3.5 text-[#E08B2B]" />
              <span>Exportar Excel</span>
            </button>

            <button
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
        </div>

        {/* Filters Bar */}
        <div className="p-3.5 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] flex flex-wrap items-center gap-2.5 text-xs">
          {/* Filter Data Selector */}
          <div className="flex items-center gap-1 bg-[#1A0E1A] p-1 rounded-[6px] border border-[rgba(230,215,195,0.15)]">
            <button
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
              onClick={() => setFiltroData('todos')}
              className={`px-2.5 py-1 rounded-[4px] font-semibold transition-all cursor-pointer ${
                filtroData === 'todos'
                  ? 'bg-[#E08B2B] text-[#140C14] font-bold'
                  : 'text-[#D4C3B3] hover:text-[#F7EFE5]'
              }`}
            >
              Todos os Dias
            </button>
            <button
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
                {s.nome}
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
                          <span>{t.separador_nome}</span>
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
    </div>
  );
};
