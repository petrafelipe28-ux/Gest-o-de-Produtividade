import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import {
  Clock,
  Download,
  FileSpreadsheet,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  FileCode2,
  Layers,
  History,
  Settings2,
  X,
  Sparkles,
  ShieldCheck,
  Zap
} from 'lucide-react';
import { exportDadosFiscaisComTiming } from '../utils/exportUtils';
import { formatTimeSP, formatDateTimeSP } from '../utils/dateUtils';

interface FiscalTimingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export interface FiscalExportBatch {
  id: string;
  protocoloLote: string;
  cfop: string;
  timestamp: string;
  totalRegistros: number;
  totalItens: number;
  formato: 'xlsx' | 'csv';
}

const CFOP_OPTIONS = [
  { value: '5.102', label: '5.102 - Venda de mercadoria adquirida de terceiros (Estadual)' },
  { value: '6.102', label: '6.102 - Venda de mercadoria adquirida de terceiros (Interestadual)' },
  { value: '5.905', label: '5.905 - Remessa para depósito fechado ou armazém geral' },
  { value: '6.905', label: '6.905 - Remessa interestadual para depósito fechado' },
  { value: '5.949', label: '5.949 - Outra saída de mercadoria ou prestação de serviço (Estadual)' },
  { value: '6.949', label: '6.949 - Outra saída de mercadoria interestadual' }
];

const INTERVAL_OPTIONS = [
  { label: '5 minutos', value: 5 },
  { label: '10 minutos', value: 10 },
  { label: '15 minutos (Padrão)', value: 15 },
  { label: '30 minutos', value: 30 },
  { label: '45 minutos', value: 45 },
  { label: '60 minutos (1 hora)', value: 60 },
  { label: '120 minutos (2 horas)', value: 120 }
];

export const FiscalTimingModal: React.FC<FiscalTimingModalProps> = ({ isOpen, onClose }) => {
  const { lancamentos, caixasBase, currentSupervisor } = useApp();

  // Timing state
  const [intervalMinutes, setIntervalMinutes] = useState<number>(() => {
    const saved = localStorage.getItem('cd_fiscal_interval');
    return saved ? parseInt(saved, 10) : 15;
  });

  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    const saved = localStorage.getItem('cd_fiscal_seconds_left');
    return saved ? parseInt(saved, 10) : intervalMinutes * 60;
  });

  const [isRunning, setIsRunning] = useState<boolean>(() => {
    const saved = localStorage.getItem('cd_fiscal_is_running');
    return saved !== null ? saved === 'true' : true;
  });

  const [autoDownload, setAutoDownload] = useState<boolean>(() => {
    const saved = localStorage.getItem('cd_fiscal_auto_download');
    return saved !== null ? saved === 'true' : true;
  });

  const [cfop, setCfop] = useState<string>(() => {
    return localStorage.getItem('cd_fiscal_cfop') || '5.102';
  });

  const [exportFormat, setExportFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [lastExport, setLastExport] = useState<FiscalExportBatch | null>(null);
  const [exportHistory, setExportHistory] = useState<FiscalExportBatch[]>(() => {
    try {
      const saved = localStorage.getItem('cd_fiscal_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  // Sync state to localStorage
  useEffect(() => {
    localStorage.setItem('cd_fiscal_interval', String(intervalMinutes));
    localStorage.setItem('cd_fiscal_seconds_left', String(secondsLeft));
    localStorage.setItem('cd_fiscal_is_running', String(isRunning));
    localStorage.setItem('cd_fiscal_auto_download', String(autoDownload));
    localStorage.setItem('cd_fiscal_cfop', cfop);
  }, [intervalMinutes, secondsLeft, isRunning, autoDownload, cfop]);

  useEffect(() => {
    localStorage.setItem('cd_fiscal_history', JSON.stringify(exportHistory.slice(0, 20)));
  }, [exportHistory]);

  // Execute export helper
  const performExport = (format: 'xlsx' | 'csv' = exportFormat, isAuto = false) => {
    if (lancamentos.length === 0) {
      setStatusFeedback('Nenhum lançamento no período para exportação fiscal.');
      setTimeout(() => setStatusFeedback(null), 4000);
      return;
    }

    const now = new Date();
    const dateStr = now.toISOString().split('T')[0].replace(/-/g, '');
    const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '');
    const loteId = `LOT-${cfop.replace('.', '')}-${dateStr}-${timeStr}`;

    const res = exportDadosFiscaisComTiming(lancamentos, caixasBase, format, {
      cfopPadrao: cfop,
      protocoloLote: loteId,
      timingIntervalMinutes: intervalMinutes
    });

    const newBatch: FiscalExportBatch = {
      id: `batch_${Date.now()}`,
      protocoloLote: loteId,
      cfop,
      timestamp: now.toISOString(),
      totalRegistros: res.totalRegistros,
      totalItens: res.totalItens,
      formato: format
    };

    setLastExport(newBatch);
    setExportHistory(prev => [newBatch, ...prev].slice(0, 30));

    const msg = isAuto
      ? `Exportação Fiscal Automática executada com sucesso! Lote: ${loteId}`
      : `Lote Fiscal ${loteId} exportado com sucesso (${res.totalRegistros} caixas / ${res.totalItens} itens)!`;

    setStatusFeedback(msg);
    setTimeout(() => setStatusFeedback(null), 5000);
  };

  // Timer interval loop
  useEffect(() => {
    let timer: any = null;
    if (isRunning) {
      timer = setInterval(() => {
        setSecondsLeft(prev => {
          if (prev <= 1) {
            // Trigger auto export if enabled
            if (autoDownload) {
              performExport(exportFormat, true);
            }
            return intervalMinutes * 60;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRunning, intervalMinutes, autoDownload, exportFormat, lancamentos, caixasBase, cfop]);

  const handleResetTimer = () => {
    setSecondsLeft(intervalMinutes * 60);
    setStatusFeedback('Contador de timing reiniciado.');
    setTimeout(() => setStatusFeedback(null), 3000);
  };

  const handleChangeInterval = (newMinutes: number) => {
    setIntervalMinutes(newMinutes);
    setSecondsLeft(newMinutes * 60);
  };

  // Format mm:ss
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const progressPercent = Math.max(0, Math.min(100, ((intervalMinutes * 60 - secondsLeft) / (intervalMinutes * 60)) * 100));

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[12px] w-full max-w-2xl shadow-2xl overflow-hidden text-[#F7EFE5] flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[rgba(230,215,195,0.1)] bg-[#1A0E1A]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 text-[#E08B2B] flex items-center justify-center font-bold shadow-inner">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#F7EFE5]">
                  Timing & Exportação de Dados Fiscais
                </h2>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-[4px] bg-[#E08B2B]/20 text-[#E08B2B] border border-[#E08B2B]/30 font-semibold">
                  Código Fiscal & CFOP
                </span>
              </div>
              <p className="text-xs text-[#D4C3B3]">
                Agendamento de lote, protocolo fiscal SEFAZ/ERP e exportação periódica
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-[6px] text-[#D4C3B3] hover:text-[#F7EFE5] hover:bg-[#2E1C2E] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback Bar */}
        {statusFeedback && (
          <div className="mx-6 mt-4 p-3 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 text-[#2D8A66] text-xs flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusFeedback}</span>
          </div>
        )}

        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* TIMING CARD DISPLAY */}
          <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-5 shadow-lg relative overflow-hidden">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              {/* Counter Display */}
              <div className="text-center sm:text-left">
                <span className="text-xs uppercase font-bold tracking-wider text-[#D4C3B3] flex items-center gap-1.5 justify-center sm:justify-start">
                  <Clock className="w-3.5 h-3.5 text-[#E08B2B]" />
                  Próximo Disparo do Lote Fiscal
                </span>
                <div className="text-4xl sm:text-5xl font-mono font-black text-[#E08B2B] tracking-tight mt-1">
                  {formattedTime}
                </div>
                <div className="text-[11px] text-[#D4C3B3] mt-1 flex items-center gap-2 justify-center sm:justify-start">
                  <span className={`inline-block w-2 h-2 rounded-full ${isRunning ? 'bg-[#2D8A66] animate-pulse' : 'bg-[#E08B2B]'}`} />
                  <span>{isRunning ? 'Timing ativo em contagem regressiva' : 'Timing pausado'}</span>
                  <span>•</span>
                  <span>Ciclo: a cada {intervalMinutes} min</span>
                </div>
              </div>

              {/* Action Buttons for Timer */}
              <div className="flex items-center gap-2 flex-wrap justify-center">
                <button
                  onClick={() => setIsRunning(!isRunning)}
                  className={`flex items-center gap-1.5 px-4 py-2.5 rounded-[6px] font-bold text-xs transition-all shadow-md cursor-pointer ${
                    isRunning
                      ? 'bg-[#2E1C2E] hover:bg-[#3B243B] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)]'
                      : 'bg-[#2D8A66] hover:bg-[#257254] text-white shadow-[#2D8A66]/20'
                  }`}
                >
                  {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  <span>{isRunning ? 'Pausar Timing' : 'Iniciar Timing'}</span>
                </button>

                <button
                  onClick={handleResetTimer}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)] text-xs font-semibold transition-colors cursor-pointer"
                  title="Reiniciar contador para o início do ciclo"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Resetar</span>
                </button>

                <button
                  onClick={() => performExport(exportFormat, false)}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] text-[#140C14] font-bold text-xs shadow-md shadow-[#E08B2B]/20 transition-colors cursor-pointer"
                  title="Disparar exportação fiscal imediata agora"
                >
                  <Zap className="w-4 h-4" />
                  <span>Exportar Agora</span>
                </button>
              </div>
            </div>

            {/* Visual Progress Bar */}
            <div className="mt-4 w-full bg-[#231523] rounded-full h-2 overflow-hidden border border-[rgba(230,215,195,0.1)]">
              <div
                className="bg-gradient-to-r from-[#E08B2B] to-[#2D8A66] h-full transition-all duration-1000 ease-linear rounded-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* FISCAL SETTINGS CONFIGURATION */}
          <div className="grid sm:grid-cols-2 gap-4">
            {/* Interval & Auto-download */}
            <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-4 space-y-3">
              <h4 className="text-xs font-bold text-[#F7EFE5] flex items-center gap-1.5">
                <Settings2 className="w-3.5 h-3.5 text-[#E08B2B]" />
                Configurações do Intervalo de Timing
              </h4>

              <div>
                <label className="block text-[11px] text-[#D4C3B3] mb-1">
                  Intervalo de Tempo entre Lotes:
                </label>
                <select
                  value={intervalMinutes}
                  onChange={e => handleChangeInterval(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] font-medium cursor-pointer"
                >
                  {INTERVAL_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value} className="bg-[#231523] text-[#F7EFE5]">{opt.label}</option>
                  ))}
                </select>
              </div>

              <label className="flex items-start gap-2 text-xs text-[#D4C3B3] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={autoDownload}
                  onChange={e => setAutoDownload(e.target.checked)}
                  className="mt-0.5 rounded border-[rgba(230,215,195,0.3)] bg-[#231523] text-[#E08B2B] focus:ring-[#E08B2B] accent-[#E08B2B] cursor-pointer"
                />
                <div>
                  <span className="font-semibold text-[#F7EFE5]">Auto-Download ao Zerar Timer</span>
                  <p className="text-[11px] text-[#B8A898]">
                    Gera e baixa automaticamente a planilha fiscal quando a contagem regressiva chega a 00:00.
                  </p>
                </div>
              </label>
            </div>

            {/* CFOP & Fiscal Code Configuration */}
            <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-4 space-y-3">
              <h4 className="text-xs font-bold text-[#F7EFE5] flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-[#E08B2B]" />
                Código Fiscal & Formato do Arquivo
              </h4>

              <div>
                <label className="block text-[11px] text-[#D4C3B3] mb-1">
                  Código Fiscal Padrão (CFOP):
                </label>
                <select
                  value={cfop}
                  onChange={e => setCfop(e.target.value)}
                  className="w-full px-3 py-2 bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] font-medium cursor-pointer"
                >
                  {CFOP_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value} className="bg-[#231523] text-[#F7EFE5]">{opt.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#D4C3B3] mb-1">
                  Formato de Saída:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExportFormat('xlsx')}
                    className={`py-1.5 px-3 rounded-[6px] text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      exportFormat === 'xlsx'
                        ? 'bg-[#2D8A66]/20 text-[#2D8A66] border-[#2D8A66]/50'
                        : 'bg-[#231523] text-[#D4C3B3] border-[rgba(230,215,195,0.15)] hover:text-[#F7EFE5]'
                    }`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel (.xlsx)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportFormat('csv')}
                    className={`py-1.5 px-3 rounded-[6px] text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      exportFormat === 'csv'
                        ? 'bg-[#E08B2B]/20 text-[#E08B2B] border-[#E08B2B]/50'
                        : 'bg-[#231523] text-[#D4C3B3] border-[rgba(230,215,195,0.15)] hover:text-[#F7EFE5]'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV (.csv)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* PREVIEW OF FISCAL FIELDS */}
          <div className="p-4 rounded-[8px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-xs text-[#D4C3B3] space-y-2">
            <div className="flex items-center gap-2 text-[#F7EFE5] font-bold">
              <ShieldCheck className="w-4 h-4 text-[#2D8A66]" />
              <span>Colunas e Metadados Incluídos no Arquivo Fiscal:</span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] pt-1">
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Protocolo Lote Fiscal</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30 font-mono">CFOP {cfop}</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Chave NFe / Rastreio</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Código Caixa</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Número Pedido</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Qtd Itens</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Separador Responsável</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Supervisor & Cargo</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">CEP & Rota</span>
              <span className="px-2 py-0.5 rounded-[4px] bg-[#231523] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">Timestamp SP</span>
            </div>
          </div>

          {/* EXPORT HISTORY TABLE */}
          {exportHistory.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#F7EFE5]">
                <span className="flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#E08B2B]" />
                  Histórico de Lotes Fiscais Exportados ({exportHistory.length})
                </span>
                <button
                  onClick={() => setExportHistory([])}
                  className="text-[11px] text-[#B8A898] hover:text-rose-400 transition-colors cursor-pointer"
                >
                  Limpar Histórico
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {exportHistory.map(batch => (
                  <div
                    key={batch.id}
                    className="flex items-center justify-between p-2.5 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-[4px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center font-mono font-bold text-[10px] border border-[#E08B2B]/30">
                        {batch.formato.toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#F7EFE5] font-bold">{batch.protocoloLote}</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded-[4px] bg-[#231523] text-[#E08B2B] border border-[rgba(230,215,195,0.1)]">
                            CFOP {batch.cfop}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#D4C3B3]">
                          {formatDateTimeSP(batch.timestamp)} • {batch.totalRegistros} caixas • {batch.totalItens} itens
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => performExport(batch.formato, false)}
                      className="px-2.5 py-1 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                    >
                      <Download className="w-3 h-3" />
                      <span>Reexportar</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default FiscalTimingModal;
