import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import {
  Boxes,
  Barcode,
  Search,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Download,
  Trash2,
  Edit2,
  Calendar,
  Filter,
  Plus,
  RefreshCw,
  User,
  Package,
  Layers,
  Sparkles,
  Info,
  Clock,
  ListPlus,
  Zap,
  ClipboardList,
  X,
  Check,
  AlertCircle,
  Cloud
} from 'lucide-react';
import { Lancamento, CaixaBase, Separador, PeriodoFiltro } from '../types';
import { formatDateTimeSP, formatRelativeSP, getPeriodDates } from '../utils/dateUtils';
import { exportLancamentos } from '../utils/exportUtils';
import { playScannerBeep } from '../utils/audioUtils';

interface BatchItem {
  tempId: string;
  caixa: string;
  pedido: string;
  itens: number;
  cep_entrega?: string;
  rota?: string;
  origem: 'base' | 'manual';
  jaLancada: boolean;
}

interface LancamentosViewProps {
  onOpenFiscalTiming?: () => void;
  onOpenFirebase?: () => void;
}

export const LancamentosView: React.FC<LancamentosViewProps> = ({
  onOpenFiscalTiming,
  onOpenFirebase
}) => {
  const {
    lancamentos,
    caixasBase,
    separadores,
    supervisores,
    currentSupervisor,
    addLancamento,
    addLancamentoBatch,
    updateLancamento,
    deleteLancamento,
    deleteLancamentosBatch,
    updateLancamentosBatch,
    lookupCaixa
  } = useApp();

  // Mode: 'single' (Bipagem Única Direta) or 'batch' (Bipagem Múltipla / Vários Picklists)
  const [scanMode, setScanMode] = useState<'single' | 'batch'>('batch');

  const [recentSaved, setRecentSaved] = useState<Array<{ id: string; caixa: string; separador: string; itens: number; time: string }>>([]);

  // Single Form State
  const [caixaInput, setCaixaInput] = useState('');
  const [selectedSeparadorId, setSelectedSeparadorId] = useState('');
  const [pedidoInput, setPedidoInput] = useState('');
  const [itensInput, setItensInput] = useState<number | ''>('');
  const [observacoesInput, setObservacoesInput] = useState('');

  // Single Lookup result state
  const [lookupLoading, setLookupLoading] = useState(false);
  const [foundCaixa, setFoundCaixa] = useState<CaixaBase | null>(null);
  const [isDuplicateWarning, setIsDuplicateWarning] = useState(false);
  const [duplicateHistory, setDuplicateHistory] = useState<Lancamento[]>([]);
  const [lookupFeedback, setLookupFeedback] = useState<string | null>(null);

  // Batch Form State
  const [batchSeparadorId, setBatchSeparadorId] = useState('');
  const [batchScanInput, setBatchScanInput] = useState('');
  const [batchPasteInput, setBatchPasteInput] = useState('');
  const [showPasteArea, setShowPasteArea] = useState(false);
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchObs, setBatchObs] = useState('');
  const [batchScanning, setBatchScanning] = useState(false);
  const [lastScannedFeedback, setLastScannedFeedback] = useState<{
    caixa: string;
    itens: number;
    found: boolean;
  } | null>(null);

  // Global feedback and loading
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Filters state
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('hoje');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSupervisor, setFilterSupervisor] = useState<string>('todos');
  const [filterSeparador, setFilterSeparador] = useState<string>('todos');

  // Edit Modal State
  const [editingLancamento, setEditingLancamento] = useState<Lancamento | null>(null);
  const [editSepId, setEditSepId] = useState('');
  const [editCaixa, setEditCaixa] = useState('');
  const [editPedido, setEditPedido] = useState('');
  const [editItens, setEditItens] = useState<number>(1);
  const [editObs, setEditObs] = useState('');

  // Delete Modal State
  const [lancamentoToDelete, setLancamentoToDelete] = useState<Lancamento | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Bulk Selection & Operations State
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
  const [isBulkEditModalOpen, setIsBulkEditModalOpen] = useState(false);
  const [bulkEditSepId, setBulkEditSepId] = useState('');
  const [bulkEditObs, setBulkEditObs] = useState('');
  const [applyBulkSep, setApplyBulkSep] = useState(true);
  const [applyBulkObs, setApplyBulkObs] = useState(false);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);

  const singleCaixaInputRef = useRef<HTMLInputElement>(null);
  const batchScanInputRef = useRef<HTMLInputElement>(null);

  // Active pickers sorted alphabetically
  const activeSeparadores = separadores
    .filter(s => s.ativo)
    .sort((a, b) => a.nome.localeCompare(b.nome));

  // Auto-select active separador on mount and keep persisted
  useEffect(() => {
    if (activeSeparadores.length > 0) {
      const saved = localStorage.getItem('last_active_separador_id');
      const foundSaved = saved && activeSeparadores.find(s => s.id === saved);
      const defaultId = foundSaved ? foundSaved.id : activeSeparadores[0].id;

      if (!selectedSeparadorId) {
        setSelectedSeparadorId(defaultId);
      }
      if (!batchSeparadorId) {
        setBatchSeparadorId(defaultId);
      }
    }
  }, [activeSeparadores]);

  const handleSelectSeparador = (id: string) => {
    setSelectedSeparadorId(id);
    setBatchSeparadorId(id);
    localStorage.setItem('last_active_separador_id', id);
  };

  // Set lookup cache map for instantaneous local lookups
  const caixasMap = React.useMemo(() => {
    const map = new Map<string, CaixaBase>();
    caixasBase.forEach(c => {
      map.set(c.caixa.trim().toUpperCase(), c);
    });
    return map;
  }, [caixasBase]);

  const lancamentosSet = React.useMemo(() => {
    const set = new Set<string>();
    lancamentos.forEach(l => {
      set.add(l.caixa.trim().toUpperCase());
    });
    return set;
  }, [lancamentos]);

  // -------------------------------------------------------------
  // SINGLE SCAN MODE LOOKUP
  // -------------------------------------------------------------
  useEffect(() => {
    if (scanMode !== 'single') return;
    const clean = caixaInput.trim().toUpperCase();
    if (!clean || clean.length < 2) {
      setFoundCaixa(null);
      setIsDuplicateWarning(false);
      setDuplicateHistory([]);
      setLookupFeedback(null);
      return;
    }

    const timer = setTimeout(async () => {
      setLookupLoading(true);
      try {
        const result = await lookupCaixa(clean);
        if (result && result.caixa) {
          setFoundCaixa(result.caixa);
          setPedidoInput(result.caixa.pedido);
          setItensInput(result.caixa.itens);
          setLookupFeedback(
            `Localizado na Base: Pedido ${result.caixa.pedido} • ${result.caixa.itens} itens${result.caixa.rota ? ` • Rota: ${result.caixa.rota}` : ''}${result.caixa.cep_entrega ? ` • CEP: ${result.caixa.cep_entrega}` : ''}`
          );

          if (result.jaLancada) {
            setIsDuplicateWarning(true);
            setDuplicateHistory(result.historicoLancamentos);
          } else {
            setIsDuplicateWarning(false);
            setDuplicateHistory([]);
          }
        } else {
          setFoundCaixa(null);
          const localMatch = lancamentos.filter(l => l.caixa.toUpperCase() === clean);
          if (localMatch.length > 0) {
            setIsDuplicateWarning(true);
            setDuplicateHistory(localMatch);
            setPedidoInput(localMatch[0].pedido);
            setItensInput(localMatch[0].itens);
            setLookupFeedback('⚠️ Caixa não encontrada na Base Geral, mas já foi lançada anteriormente.');
          } else {
            setIsDuplicateWarning(false);
            setDuplicateHistory([]);
            setLookupFeedback('ℹ️ Caixa não encontrada na Base Geral. Preencha o pedido e itens manualmente.');
          }
        }
      } catch (err) {
        console.error('Lookup error:', err);
      } finally {
        setLookupLoading(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [caixaInput, lookupCaixa, lancamentos, scanMode]);

  // Handle Single Submit Form
  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCaixa = caixaInput.trim().toUpperCase();

    if (!cleanCaixa) {
      playScannerBeep('error');
      setSaveError('Digite ou bipe o código da caixa');
      return;
    }

    const sepId = selectedSeparadorId || batchSeparadorId || activeSeparadores[0]?.id;
    if (!sepId) {
      playScannerBeep('error');
      setSaveError('Selecione o separador responsável antes de salvar.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const finalPedido = pedidoInput.trim() || (foundCaixa ? foundCaixa.pedido : `PED-${cleanCaixa}`);
      const finalItens = typeof itensInput === 'number' && itensInput > 0 ? itensInput : (foundCaixa?.itens || 1);

      const result = await addLancamento({
        caixa: cleanCaixa,
        separador_id: sepId,
        pedido: finalPedido,
        itens: finalItens,
        observacoes: observacoesInput.trim() || undefined
      });

      playScannerBeep('success');
      const sep = separadores.find(s => s.id === sepId);
      const sepName = sep ? sep.nome : 'Separador';

      setSaveSuccess(
        `✅ Caixa ${result.lancamento.caixa} (${finalItens} itens) salva no Firebase Firestore para ${sepName}!`
      );

      setRecentSaved(prev => [
        {
          id: result.lancamento.id,
          caixa: result.lancamento.caixa,
          separador: sepName,
          itens: finalItens,
          time: new Date().toLocaleTimeString('pt-BR')
        },
        ...prev.slice(0, 9)
      ]);

      // Reset box input and focus back for rapid scanning
      setCaixaInput('');
      setPedidoInput('');
      setItensInput('');
      setObservacoesInput('');
      setFoundCaixa(null);
      setIsDuplicateWarning(false);
      setDuplicateHistory([]);
      setLookupFeedback(null);

      singleCaixaInputRef.current?.focus();
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      playScannerBeep('error');
      setSaveError(err.message || 'Erro ao registrar lançamento no Firebase');
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------
  // BATCH SCANNING FUNCTIONS
  // -------------------------------------------------------------
  const processCaixaCode = (rawCode: string): BatchItem => {
    const clean = rawCode.trim().toUpperCase();
    const matched = caixasMap.get(clean);
    const jaLancada = lancamentosSet.has(clean);

    if (matched) {
      return {
        tempId: `${clean}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        caixa: matched.caixa,
        pedido: matched.pedido,
        itens: matched.itens || 1,
        cep_entrega: matched.cep_entrega,
        rota: matched.rota || '',
        origem: 'base',
        jaLancada
      };
    } else {
      return {
        tempId: `${clean}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        caixa: clean,
        pedido: `PED-${clean}`,
        itens: 1,
        origem: 'manual',
        jaLancada
      };
    }
  };

  // Continuous scanner: adds to batch queue on Enter/Beep
  const handleBatchScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = batchScanInput.trim();
      if (!code) return;

      const sepId = batchSeparadorId || selectedSeparadorId || activeSeparadores[0]?.id;
      if (!sepId) {
        playScannerBeep('error');
        setSaveError('⚠️ Selecione o Separador de Pedidos Responsável antes de bipar.');
        return;
      }

      const newItem = processCaixaCode(code);
      playScannerBeep('success');
      setBatchItems(prev => [newItem, ...prev]);
      setLastScannedFeedback({
        caixa: newItem.caixa,
        itens: newItem.itens,
        found: newItem.origem === 'base'
      });
      setBatchScanInput('');
      batchScanInputRef.current?.focus();
      setTimeout(() => setLastScannedFeedback(null), 3000);
    }
  };

  // Process pasted list of picklists
  const handleProcessPastedCodes = () => {
    if (!batchPasteInput.trim()) return;

    // Split by newlines, tabs, commas, or spaces
    const codes = batchPasteInput
      .split(/[\n\r,\t; ]+/)
      .map(c => c.trim().toUpperCase())
      .filter(c => c.length > 0);

    if (codes.length === 0) return;

    const newItems = codes.map(c => processCaixaCode(c));
    setBatchItems(prev => [...newItems, ...prev]);
    setBatchPasteInput('');
    setShowPasteArea(false);
    setSaveSuccess(`Adicionados ${newItems.length} picklists na fila de conferência.`);
    setTimeout(() => setSaveSuccess(null), 4000);
  };

  const handleRemoveBatchItem = (tempId: string) => {
    setBatchItems(prev => prev.filter(item => item.tempId !== tempId));
  };

  const handleClearBatch = () => {
    setBatchItems([]);
    setLastScannedFeedback(null);
  };

  const handleConfirmBatchLaunch = async () => {
    if (batchItems.length === 0) {
      setSaveError('Nenhum picklist na fila para lançar. Bipe ao menos uma caixa antes de confirmar.');
      return;
    }

    const sepId = batchSeparadorId || selectedSeparadorId || activeSeparadores[0]?.id;
    if (!sepId) {
      playScannerBeep('error');
      setSaveError('⚠️ Por favor, selecione o Separador de Pedidos Responsável no campo "1. Separador" antes de confirmar o lote.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const payload = batchItems.map(item => ({
        separador_id: sepId,
        caixa: item.caixa,
        pedido: item.pedido,
        itens: item.itens,
        observacoes: batchObs.trim() || undefined
      }));

      const res = await addLancamentoBatch(payload);
      playScannerBeep('success');
      const sep = separadores.find(s => s.id === sepId);
      const sepName = sep ? sep.nome : 'Separador';

      setSaveSuccess(
        `🚀 Lote de ${res.totalInserted || payload.length} caixas gravado com sucesso e 100% sincronizado no Firebase Cloud para ${sepName}!`
      );

      setBatchItems([]);
      setBatchObs('');
      setLastScannedFeedback(null);
      batchScanInputRef.current?.focus();
      setTimeout(() => setSaveSuccess(null), 6000);
    } catch (err: any) {
      playScannerBeep('error');
      setSaveError(err.message || 'Erro ao lançar lote de picklists no Firebase');
    } finally {
      setSaving(false);
    }
  };

  // Edit Modal Handlers
  const handleOpenEdit = (l: Lancamento) => {
    setEditingLancamento(l);
    setEditSepId(l.separador_id);
    setEditCaixa(l.caixa);
    setEditPedido(l.pedido);
    setEditItens(l.itens);
    setEditObs(l.observacoes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLancamento) return;

    try {
      await updateLancamento(editingLancamento.id, {
        separador_id: editSepId,
        caixa: editCaixa,
        pedido: editPedido,
        itens: editItens,
        observacoes: editObs
      });
      setEditingLancamento(null);
      setSaveSuccess('Lançamento atualizado com sucesso!');
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setSaveError(err.message || 'Erro ao salvar alteração');
    }
  };

  // Delete Modal Handler
  const handleConfirmDelete = async () => {
    if (!lancamentoToDelete) return;
    setIsDeleting(true);
    try {
      await deleteLancamento(lancamentoToDelete.id);
      setSaveSuccess(`Lançamento da caixa ${lancamentoToDelete.caixa} excluído com sucesso.`);
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(lancamentoToDelete.id);
        return next;
      });
      setLancamentoToDelete(null);
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setSaveError(err.message || 'Erro ao excluir lançamento');
    } finally {
      setIsDeleting(false);
    }
  };

  // Selection Handlers
  const handleToggleRow = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleOpenBulkEdit = () => {
    if (selectedIds.size === 0) return;
    setBulkEditSepId(activeSeparadores[0]?.id || '');
    setBulkEditObs('');
    setApplyBulkSep(true);
    setApplyBulkObs(false);
    setIsBulkEditModalOpen(true);
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    try {
      const idsArray = Array.from(selectedIds);
      const res = await deleteLancamentosBatch(idsArray);
      setSaveSuccess(`🗑️ ${res.deletedCount || idsArray.length} lançamentos excluídos com sucesso.`);
      setSelectedIds(new Set());
      setIsBulkDeleteModalOpen(false);
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setSaveError(err.message || 'Erro ao excluir lançamentos selecionados');
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleConfirmBulkEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;
    if (!applyBulkSep && !applyBulkObs) {
      setSaveError('Selecione ao menos uma opção para atualizar (Separador ou Observações).');
      return;
    }

    setIsBulkProcessing(true);
    try {
      const idsArray = Array.from(selectedIds);
      const updates: { separador_id?: string; observacoes?: string } = {};
      if (applyBulkSep && bulkEditSepId) {
        updates.separador_id = bulkEditSepId;
      }
      if (applyBulkObs) {
        updates.observacoes = bulkEditObs;
      }

      const res = await updateLancamentosBatch(idsArray, updates);
      setSaveSuccess(`✏️ ${res.updatedCount || idsArray.length} lançamentos atualizados com sucesso.`);
      setSelectedIds(new Set());
      setIsBulkEditModalOpen(false);
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setSaveError(err.message || 'Erro ao atualizar lançamentos selecionados');
    } finally {
      setIsBulkProcessing(false);
    }
  };

  // Filtered Lancamentos calculations
  const { startDate, endDate, label: periodoLabel } = getPeriodDates(periodo, customStart, customEnd);

  const filteredLancamentos = lancamentos.filter(l => {
    const lTime = new Date(l.data).getTime();
    if (startDate && lTime < new Date(startDate).getTime()) return false;
    if (endDate && lTime > new Date(endDate).getTime()) return false;

    if (filterSupervisor !== 'todos' && l.autor !== filterSupervisor) return false;
    if (filterSeparador !== 'todos' && l.separador_id !== filterSeparador) return false;

    if (searchTerm) {
      const term = searchTerm.toLowerCase().trim();
      const match =
        l.caixa.toLowerCase().includes(term) ||
        l.pedido.toLowerCase().includes(term) ||
        l.separador_nome.toLowerCase().includes(term) ||
        l.autor.toLowerCase().includes(term) ||
        (l.observacoes && l.observacoes.toLowerCase().includes(term));
      if (!match) return false;
    }

    return true;
  });

  const allFilteredSelected = filteredLancamentos.length > 0 && filteredLancamentos.every(l => selectedIds.has(l.id));
  const someFilteredSelected = filteredLancamentos.some(l => selectedIds.has(l.id));
  const selectedInFilterCount = filteredLancamentos.filter(l => selectedIds.has(l.id)).length;

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filteredLancamentos.forEach(l => next.delete(l.id));
        return next;
      });
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filteredLancamentos.forEach(l => next.add(l.id));
        return next;
      });
    }
  };

  const totalCaixas = filteredLancamentos.length;
  const totalItens = filteredLancamentos.reduce((acc, l) => acc + (Number(l.itens) || 1), 0);
  const totalPedidos = new Set(filteredLancamentos.map(l => l.pedido)).size;
  const mediaItensPorCaixa = totalCaixas > 0 ? (totalItens / totalCaixas).toFixed(1) : '0';

  const uniqueSupervisors = Array.from(new Set(lancamentos.map(l => l.autor)));

  // Batch queue calculations
  const batchTotalItems = batchItems.reduce((acc, i) => acc + i.itens, 0);

  return (
    <div className="space-y-6">
      {/* SECTION 1: SCAN & LAUNCH INTERFACE WITH BATCH & SINGLE MODES */}
      <div className="bg-[#18181b] border border-zinc-800 rounded-xl shadow-xl overflow-hidden">
        {/* Firebase Cloud Official Data Destination Banner */}
        <div className="px-5 py-2.5 bg-gradient-to-r from-amber-950/40 via-[#181a24] to-[#121620] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-zinc-200 font-semibold">
              Destino dos Dados: <strong className="text-amber-400 font-bold">Google Firebase Firestore</strong>
            </span>
            <span className="text-zinc-400 text-[11px] hidden md:inline font-mono">
              (Coleção oficial: lancamentos • Sincronização Cloud Ativa)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold">
              {lancamentos.length} caixas salvas no Firebase
            </span>
            {onOpenFirebase && (
              <button
                type="button"
                onClick={onOpenFirebase}
                className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Cloud className="w-3 h-3" />
                <span>Status Firebase</span>
              </button>
            )}
          </div>
        </div>

        {/* Mode Switcher Tab Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 bg-[#141416] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Barcode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-100">
                Registro de Produtividade dos Separadores
              </h2>
              <p className="text-xs text-zinc-400">
                Bipe múltiplos picklists de uma só vez ou faça lançamentos individuais em tempo real
              </p>
            </div>
          </div>

          {/* Mode Switch Tabs */}
          <div className="flex items-center p-1 bg-[#101012] border border-zinc-700/80 rounded-lg">
            <button
              onClick={() => setScanMode('batch')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                scanMode === 'batch'
                  ? 'bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Bipagem em Lote (Múltiplos Picklists)</span>
            </button>

            <button
              onClick={() => setScanMode('single')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                scanMode === 'single'
                  ? 'bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Bipagem Individual</span>
            </button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* MODE A: BATCH SCANNING (MÚLTIPLOS PICKLISTS POR VEZ) */}
        {/* ============================================================== */}
        {scanMode === 'batch' && (
          <div className="p-5 space-y-4">
            {/* Top controls: Separator & Barcode Input */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Separador Select */}
              <div className="lg:col-span-6">
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-400 mb-1.5">
                  1. Separador de Pedidos Responsável *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-3.5" />
                  <select
                    required
                    value={batchSeparadorId}
                    onChange={e => setBatchSeparadorId(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-[#121214] border border-zinc-700 rounded-lg text-sm font-bold text-zinc-100 focus:outline-none focus:border-amber-500 transition-colors"
                  >
                    <option value="">-- Selecione o Separador ({activeSeparadores.length} Ativos) --</option>
                    {activeSeparadores.map(sep => (
                      <option key={sep.id} value={sep.id}>
                        {sep.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fast Barcode Continuous Scan Input */}
              <div className="lg:col-span-6">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-amber-400">
                    2. Bipar Picklist / Caixa (Pressione Enter ou bipe)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPasteArea(!showPasteArea)}
                    className="text-[11px] text-zinc-400 hover:text-amber-400 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>{showPasteArea ? 'Ocultar Colar em Massa' : 'Colar Lista de Caixas'}</span>
                  </button>
                </div>

                <div className="relative">
                  <Barcode className="w-5 h-5 text-amber-400 absolute left-3 top-3" />
                  <input
                    ref={batchScanInputRef}
                    type="text"
                    autoFocus
                    placeholder="Bipe o código do picklist/caixa aqui..."
                    value={batchScanInput}
                    onChange={e => setBatchScanInput(e.target.value.toUpperCase())}
                    onKeyDown={handleBatchScanKeyDown}
                    className="w-full pl-10 pr-28 py-2.5 bg-[#101012] border-2 border-amber-500/60 rounded-lg text-base font-mono font-bold text-amber-300 placeholder-zinc-600 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-500/30 transition-all uppercase"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (batchScanInput.trim()) {
                        const newItem = processCaixaCode(batchScanInput.trim());
                        setBatchItems(prev => [newItem, ...prev]);
                        setLastScannedFeedback({
                          caixa: newItem.caixa,
                          itens: newItem.itens,
                          found: newItem.origem === 'base'
                        });
                        setBatchScanInput('');
                        batchScanInputRef.current?.focus();
                      }
                    }}
                    className="absolute right-1.5 top-1.5 bottom-1.5 px-3 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Optional Paste Area */}
            {showPasteArea && (
              <div className="p-4 rounded-xl bg-[#121214] border border-zinc-700/80 space-y-2 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                    <ClipboardList className="w-4 h-4 text-amber-400" />
                    Cole vários códigos de caixas/picklists (separados por linha ou vírgula):
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPasteArea(false)}
                    className="text-zinc-500 hover:text-zinc-300"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={batchPasteInput}
                  onChange={e => setBatchPasteInput(e.target.value.toUpperCase())}
                  placeholder="CX-1001&#10;CX-1002&#10;CX-1003"
                  className="w-full p-2.5 bg-[#0e0e10] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleProcessPastedCodes}
                    disabled={!batchPasteInput.trim()}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>Processar Lista de Caixas</span>
                  </button>
                </div>
              </div>
            )}

            {/* Quick scanned visual flash notification */}
            {lastScannedFeedback && (
              <div
                className={`p-2.5 rounded-lg text-xs flex items-center justify-between border animate-in fade-in ${
                  lastScannedFeedback.found
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Bipado: <strong className="font-mono">{lastScannedFeedback.caixa}</strong> ({lastScannedFeedback.itens} itens) —{' '}
                    {lastScannedFeedback.found ? 'Localizado na Base Geral' : 'Adicionado como avulso'}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-zinc-400">Pronto para o próximo bip</span>
              </div>
            )}

            {/* BATCH QUEUE TABLE */}
            <div className="space-y-3">
              <div className="rounded-xl border border-zinc-700/80 bg-[#121214] overflow-hidden">
                <div className="p-3.5 bg-[#151518] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                      <ListPlus className="w-4 h-4 text-amber-400" />
                      Fila de Picklists Bipados:
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                      {batchItems.length} caixas
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      {batchTotalItems} itens no total
                    </span>
                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-300/80 bg-amber-500/10 px-2.5 py-0.5 rounded border border-amber-500/20">
                      <Cloud className="w-3 h-3 text-amber-400" />
                      <span>Aguardando confirmação para enviar ao Firebase</span>
                    </span>
                  </div>

                  {batchItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearBatch}
                      className="text-xs text-zinc-400 hover:text-red-400 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar Fila</span>
                    </button>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto">
                  {batchItems.length === 0 ? (
                    <div className="py-8 text-center text-zinc-500 text-xs">
                      <Barcode className="w-7 h-7 mx-auto text-zinc-600 mb-1.5" />
                      <p className="font-semibold text-zinc-400">Nenhum picklist na fila ainda</p>
                      <p className="text-zinc-500 text-[11px] mt-0.5 max-w-md mx-auto">
                        Bipe as caixas em sequência com o leitor de código de barras. Elas são acumuladas nesta fila para conferência e, ao clicar em "Confirmar e Gravar no Firebase", todo o lote é gravado na nuvem.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[#101012] border-b border-zinc-800 text-zinc-400 font-semibold text-[11px] uppercase">
                        <tr>
                          <th className="py-2 px-3">#</th>
                          <th className="py-2 px-3">Caixa</th>
                          <th className="py-2 px-3">Pedido</th>
                          <th className="py-2 px-3 text-center">Itens</th>
                          <th className="py-2 px-3">Rota</th>
                          <th className="py-2 px-3 text-center">Status</th>
                          <th className="py-2 px-3 text-right">Remover</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60">
                        {batchItems.map((item, idx) => (
                          <tr key={item.tempId} className="hover:bg-zinc-800/40 transition-colors">
                            <td className="py-2 px-3 text-zinc-500 font-mono text-[11px]">
                              {batchItems.length - idx}
                            </td>
                            <td className="py-2 px-3 font-mono font-bold text-amber-400">
                              {item.caixa}
                            </td>
                            <td className="py-2 px-3 font-mono text-zinc-300">
                              {item.pedido}
                            </td>
                            <td className="py-2 px-3 text-center font-mono font-bold text-zinc-100">
                              {item.itens}
                            </td>
                            <td className="py-2 px-3 text-zinc-400 truncate max-w-xs">
                              {item.rota ? (
                                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[11px]">
                                  {item.rota}
                                </span>
                              ) : (
                                <span className="text-zinc-600">-</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {item.jaLancada ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                  Já Lançada
                                </span>
                              ) : item.origem === 'base' ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  Na Base
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-zinc-800 text-zinc-400 border border-zinc-700">
                                  Avulso
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveBatchItem(item.tempId)}
                                className="p-1 text-zinc-500 hover:text-red-400 hover:bg-zinc-800 rounded transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Batch Action Confirmation Bar */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-zinc-800">
                <div className="flex-1 w-full sm:w-auto">
                  <input
                    type="text"
                    placeholder="Observação opcional para todo o lote..."
                    value={batchObs}
                    onChange={e => setBatchObs(e.target.value)}
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2">
                  {batchItems.length > 0 && !batchSeparadorId && (
                    <span className="text-[11px] text-amber-400 font-medium flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      Selecione o separador acima
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleConfirmBatchLaunch}
                    disabled={saving || batchItems.length === 0}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-sm uppercase tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                  >
                    {saving ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Gravando no Firebase...</span>
                      </>
                    ) : (
                      <>
                        <Cloud className="w-4 h-4" />
                        <span>Confirmar e Gravar no Firebase ({batchItems.length} caixas • {batchTotalItems} itens)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* MODE B: SINGLE BOX SCAN FORM */}
        {/* ============================================================== */}
        {scanMode === 'single' && (
          <form onSubmit={handleSingleSubmit} className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              {/* Caixa Barcode Input */}
              <div className="md:col-span-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-400 mb-1.5">
                  1. Código da Caixa (Chave Única) *
                </label>
                <div className="relative">
                  <Barcode className="w-5 h-5 text-amber-400 absolute left-3 top-3" />
                  <input
                    ref={singleCaixaInputRef}
                    type="text"
                    required
                    autoFocus
                    placeholder="ex: CX-100201 ou bipe"
                    value={caixaInput}
                    onChange={e => setCaixaInput(e.target.value.toUpperCase())}
                    className="w-full pl-10 pr-4 py-2.5 bg-[#101012] border-2 border-amber-500/50 rounded-lg text-base font-mono font-bold text-amber-300 placeholder-zinc-600 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-500/30 transition-all uppercase"
                  />
                  {lookupLoading && (
                    <RefreshCw className="w-4 h-4 text-amber-400 animate-spin absolute right-3 top-3.5" />
                  )}
                </div>
              </div>

              {/* Separador Select */}
              <div className="md:col-span-5">
                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                  2. Separador de Pedidos *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-3.5" />
                  <select
                    required
                    value={selectedSeparadorId}
                    onChange={e => setSelectedSeparadorId(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-[#121214] border border-zinc-700 rounded-lg text-sm font-semibold text-zinc-100 focus:outline-none focus:border-amber-500 transition-colors"
                  >
                    <option value="">-- Selecione o Colaborador ({activeSeparadores.length} Ativos) --</option>
                    {activeSeparadores.map(sep => (
                      <option key={sep.id} value={sep.id}>
                        {sep.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Submit Button */}
              <div className="md:col-span-3 pt-0 md:pt-6">
                <button
                  type="submit"
                  disabled={saving || !caixaInput.trim()}
                  className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-sm uppercase tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {saving ? 'Salvando...' : 'Salvar (Enter)'}
                </button>
              </div>
            </div>

            {/* Secondary Details Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2 border-t border-zinc-800/80">
              <div>
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                  Número do Pedido
                </label>
                <input
                  type="text"
                  placeholder="ex: PED-500120"
                  value={pedidoInput}
                  onChange={e => setPedidoInput(e.target.value)}
                  className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded-md text-xs font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                  Quantidade de Itens
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="1"
                  value={itensInput}
                  onChange={e => setItensInput(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                  className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded-md text-xs font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                  Observações do Supervisor (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="ex: Conferência avulsa, recontagem, etc."
                  value={observacoesInput}
                  onChange={e => setObservacoesInput(e.target.value)}
                  className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded-md text-xs text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* Feedback & Warning messages */}
            {lookupFeedback && (
              <div
                className={`p-3 rounded-lg text-xs flex items-center justify-between gap-2 border ${
                  foundCaixa
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {foundCaixa ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-zinc-400 shrink-0" />
                  )}
                  <span>{lookupFeedback}</span>
                </div>
                {foundCaixa && (
                  <span className="text-[10px] text-emerald-400/80 font-mono">
                    Captação: {formatDateTimeSP(foundCaixa.data_captacao)}
                  </span>
                )}
              </div>
            )}

            {isDuplicateWarning && (
              <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                <div>
                  <span className="font-bold">Aviso de Duplicidade:</span> Esta caixa já possui{' '}
                  <span className="font-bold underline">{duplicateHistory.length} lançamento(s)</span> registrado(s):
                  <ul className="mt-1 space-y-0.5 list-disc list-inside text-amber-200/90 text-[11px]">
                    {duplicateHistory.slice(0, 3).map(h => (
                      <li key={h.id}>
                        {formatDateTimeSP(h.data)} por <span className="font-semibold">{h.autor}</span> para{' '}
                        <span className="font-semibold">{h.separador_nome}</span> ({h.itens} itens)
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Recent Saved in Current Session (Single Mode) */}
            {recentSaved.length > 0 && (
              <div className="pt-3 border-t border-zinc-800/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-zinc-300 flex items-center gap-1.5">
                    <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Últimas Bipagens Salvas no Firebase:</span>
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500">
                    {recentSaved.length} registros neste turno
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                  {recentSaved.slice(0, 4).map(item => (
                    <div
                      key={item.id}
                      className="p-2 rounded-lg bg-[#141416] border border-zinc-800 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-amber-400 block truncate">{item.caixa}</span>
                          <span className="text-[10px] text-zinc-400 block truncate">{item.separador}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <span className="font-bold text-zinc-200 block">{item.itens} it</span>
                        <span className="text-[10px] text-zinc-500 font-mono block">{item.time}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {/* Global Notifications inside Header */}
        {saveSuccess && (
          <div className="mx-5 mb-4 p-3 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{saveSuccess}</span>
            </div>
            <button onClick={() => setSaveSuccess(null)} className="text-emerald-400 hover:text-emerald-200">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {saveError && (
          <div className="mx-5 mb-4 p-3 rounded-lg bg-red-500/20 border border-red-500/40 text-red-300 text-xs font-semibold flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{saveError}</span>
            </div>
            <button onClick={() => setSaveError(null)} className="text-red-400 hover:text-red-200">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* SECTION 2: KPI CARDS FOR CURRENT VIEW */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between text-zinc-400 text-xs">
            <span className="font-medium">Total de Caixas</span>
            <Boxes className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono text-zinc-100">
              {totalCaixas}
            </span>
            <span className="text-xs text-zinc-400">lançadas</span>
          </div>
          <p className="text-[11px] text-amber-400/80 mt-1">{periodoLabel}</p>
        </div>

        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between text-zinc-400 text-xs">
            <span className="font-medium">Total de Itens</span>
            <Package className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono text-zinc-100">
              {totalItens}
            </span>
            <span className="text-xs text-zinc-400">unidades</span>
          </div>
          <p className="text-[11px] text-emerald-400/80 mt-1">{periodoLabel}</p>
        </div>

        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between text-zinc-400 text-xs">
            <span className="font-medium">Pedidos Únicos</span>
            <Layers className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono text-zinc-100">
              {totalPedidos}
            </span>
            <span className="text-xs text-zinc-400">pedidos distintos</span>
          </div>
          <p className="text-[11px] text-sky-400/80 mt-1">{periodoLabel}</p>
        </div>

        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 shadow-sm">
          <div className="flex items-center justify-between text-zinc-400 text-xs">
            <span className="font-medium">Média Itens / Caixa</span>
            <Sparkles className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono text-zinc-100">
              {mediaItensPorCaixa}
            </span>
            <span className="text-xs text-zinc-400">itens/cx</span>
          </div>
          <p className="text-[11px] text-zinc-400 mt-1">Eficiência média</p>
        </div>
      </div>

      {/* SECTION 3: REAL-TIME FEED & DATA TABLE */}
      <div className="bg-[#18181b] border border-zinc-800 rounded-xl shadow-xl overflow-hidden">
        {/* Table Controls Header */}
        <div className="p-4 border-b border-zinc-800 bg-[#141416] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 mr-1 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-amber-400" />
              Período:
            </span>

            <button
              onClick={() => setPeriodo('hoje')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'hoje'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              Hoje
            </button>

            <button
              onClick={() => setPeriodo('ontem')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'ontem'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              Ontem
            </button>

            <button
              onClick={() => setPeriodo('esta_semana')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'esta_semana'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              Esta Semana
            </button>

            <button
              onClick={() => setPeriodo('este_mes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'este_mes'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              Este Mês
            </button>

            <button
              onClick={() => setPeriodo('personalizado')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'personalizado'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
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
                  className="px-2 py-1 bg-[#101012] border border-zinc-700 rounded text-zinc-200"
                />
                <span className="text-zinc-500">até</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={e => setCustomEnd(e.target.value)}
                  className="px-2 py-1 bg-[#101012] border border-zinc-700 rounded text-zinc-200"
                />
              </div>
            )}
          </div>

          {/* Export Buttons */}
          <div className="flex items-center gap-2">
            {onOpenFiscalTiming && (
              <button
                onClick={onOpenFiscalTiming}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold transition-colors cursor-pointer shadow-sm"
                title="Configurar timing de exportação dos dados com Código Fiscal (CFOP)"
              >
                <Clock className="w-3.5 h-3.5 text-sky-400" />
                <span>Timing Fiscal (CFOP)</span>
              </button>
            )}

            <button
              onClick={() => exportLancamentos(filteredLancamentos, 'xlsx')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar registros filtrados para planilha Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              onClick={() => exportLancamentos(filteredLancamentos, 'csv')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar registros em formato CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Search and Secondary Filter Bar */}
        <div className="p-3.5 border-b border-zinc-800 bg-[#121214] grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por caixa, pedido, separador..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#101012] border border-zinc-700 rounded-lg text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500 transition-colors"
            />
          </div>

          {/* Filter by Supervisor Author */}
          <div>
            <select
              value={filterSupervisor}
              onChange={e => setFilterSupervisor(e.target.value)}
              className="w-full px-3 py-1.5 bg-[#101012] border border-zinc-700 rounded-lg text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
            >
              <option value="todos">Todos os Supervisores</option>
              {uniqueSupervisors.map(sup => (
                <option key={sup} value={sup}>
                  Lançados por {sup}
                </option>
              ))}
            </select>
          </div>

          {/* Filter by Separador */}
          <div>
            <select
              value={filterSeparador}
              onChange={e => setFilterSeparador(e.target.value)}
              className="w-full px-3 py-1.5 bg-[#101012] border border-zinc-700 rounded-lg text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
            >
              <option value="todos">Todos os Separadores</option>
              {separadores.map(s => (
                <option key={s.id} value={s.id}>
                  {s.nome} {!s.ativo ? '(Inativo)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Bulk Selection Action Floating/Pinned Banner */}
        {selectedIds.size > 0 && (
          <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded bg-amber-500 text-zinc-950 font-black text-xs">
                {selectedIds.size}
              </span>
              <span className="text-xs font-bold text-amber-300">
                {selectedIds.size === 1 ? '1 lançamento selecionado' : `${selectedIds.size} lançamentos selecionados`}
              </span>
              {selectedInFilterCount < selectedIds.size && (
                <span className="text-[11px] text-zinc-400">
                  ({selectedInFilterCount} visíveis nesta listagem)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenBulkEdit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-all shadow-sm cursor-pointer"
                title="Editar separador ou observações dos lançamentos selecionados"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Editar em Massa ({selectedIds.size})</span>
              </button>

              <button
                type="button"
                onClick={() => setIsBulkDeleteModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                title="Excluir lançamentos selecionados"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir Selecionados ({selectedIds.size})</span>
              </button>

              <button
                type="button"
                onClick={handleClearSelection}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 text-xs font-semibold transition-colors cursor-pointer"
                title="Desmarcar todos"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-[#101012] text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-3 w-10 text-center">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      id="select-all-lancamentos"
                      checked={allFilteredSelected}
                      ref={el => {
                        if (el) {
                          el.indeterminate = !allFilteredSelected && someFilteredSelected;
                        }
                      }}
                      onChange={handleToggleSelectAll}
                      className="w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-amber-500 focus:ring-offset-zinc-900 accent-amber-500 cursor-pointer"
                      title={allFilteredSelected ? 'Desmarcar todos os lançamentos' : 'Selecionar todos os lançamentos listados'}
                    />
                  </div>
                </th>
                <th className="py-3 px-4">Hora / Data (SP)</th>
                <th className="py-3 px-4">Caixa</th>
                <th className="py-3 px-4">Pedido</th>
                <th className="py-3 px-4 text-center">Itens</th>
                <th className="py-3 px-4">Separador</th>
                <th className="py-3 px-4">Supervisor Autor</th>
                <th className="py-3 px-4">Observações</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filteredLancamentos.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-zinc-500">
                    <Boxes className="w-8 h-8 mx-auto text-zinc-600 mb-2" />
                    <p className="font-semibold text-zinc-400">Nenhum lançamento encontrado</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Bipe os picklists acima para registrar a primeira separação do período.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredLancamentos.map((item, idx) => {
                  const isSelected = selectedIds.has(item.id);
                  const isVeryRecent = idx === 0 && new Date().getTime() - new Date(item.data).getTime() < 30000;
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-zinc-800/40 transition-colors ${
                        isSelected
                          ? 'bg-amber-500/15 border-l-2 border-amber-500'
                          : isVeryRecent
                            ? 'bg-amber-500/10'
                            : ''
                      }`}
                    >
                      <td className="py-3 px-3 w-10 text-center">
                        <div className="flex items-center justify-center">
                          <input
                            type="checkbox"
                            id={`select-lancamento-${item.id}`}
                            checked={isSelected}
                            onChange={() => handleToggleRow(item.id)}
                            className="w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-amber-500 focus:ring-offset-zinc-900 accent-amber-500 cursor-pointer"
                            title="Selecionar este lançamento"
                          />
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono text-zinc-300 whitespace-nowrap">
                        <div className="font-medium text-zinc-200">{formatDateTimeSP(item.data)}</div>
                        <div className="text-[10px] text-zinc-500">{formatRelativeSP(item.data)}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-zinc-900 text-amber-400 border border-zinc-750">
                          {item.caixa}
                        </span>
                      </td>

                      <td className="py-3 px-4 font-mono text-zinc-300">
                        {item.pedido}
                      </td>

                      <td className="py-3 px-4 text-center">
                        <span className="font-mono font-extrabold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          {item.itens}
                        </span>
                      </td>

                      <td className="py-3 px-4 font-semibold text-zinc-100">
                        {item.separador_nome}
                      </td>

                      <td className="py-3 px-4">
                        {(() => {
                          const supObj = supervisores.find(s => s.name === item.autor || (item.autor_email && s.email === item.autor_email));
                          return (
                            <div className="flex items-center gap-1.5 text-zinc-300">
                              <div
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: supObj?.avatarColor || '#f59e0b' }}
                              />
                              <div>
                                <span className="text-xs text-zinc-200 font-medium">{item.autor}</span>
                                {supObj?.cargo && (
                                  <span className="text-[10px] text-zinc-500 block leading-tight">
                                    {supObj.cargo}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-3 px-4 text-zinc-400 max-w-xs truncate">
                        {item.observacoes || '-'}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEdit(item)}
                          className="p-1.5 rounded text-zinc-400 hover:text-amber-400 hover:bg-zinc-800 transition-colors mr-1 cursor-pointer"
                          title="Editar Lançamento"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setLancamentoToDelete(item)}
                          className="p-1.5 rounded text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer"
                          title="Excluir Lançamento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer */}
        <div className="px-4 py-3 border-t border-zinc-800 bg-[#121214] flex items-center justify-between text-xs text-zinc-400">
          <span>
            Exibindo <strong className="text-zinc-200">{filteredLancamentos.length}</strong> lançamentos
            {selectedIds.size > 0 && (
              <span className="ml-2 text-amber-400">
                ({selectedIds.size} selecionados)
              </span>
            )}
          </span>
          <span className="text-[11px] font-mono text-zinc-500">
            Atualização em tempo real
          </span>
        </div>
      </div>

      {/* EDIT MODAL */}
      {editingLancamento && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#18181b] border border-zinc-700 rounded-xl w-full max-w-md shadow-2xl p-6 text-zinc-100">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800 mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-amber-400" />
                Editar Lançamento: {editingLancamento.caixa}
              </h3>
              <button
                onClick={() => setEditingLancamento(null)}
                className="p-1 text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Separador
                </label>
                <select
                  value={editSepId}
                  onChange={e => setEditSepId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                >
                  {separadores.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.nome} {!s.ativo ? '(Inativo)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Código Caixa
                  </label>
                  <input
                    type="text"
                    value={editCaixa}
                    onChange={e => setEditCaixa(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 uppercase focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Pedido
                  </label>
                  <input
                    type="text"
                    value={editPedido}
                    onChange={e => setEditPedido(e.target.value)}
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Quantidade de Itens
                </label>
                <input
                  type="number"
                  min="1"
                  value={editItens}
                  onChange={e => setEditItens(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  value={editObs}
                  onChange={e => setEditObs(e.target.value)}
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditingLancamento(null)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer"
                >
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BULK EDIT MODAL */}
      {isBulkEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#18181b] border border-amber-500/30 rounded-xl w-full max-w-lg shadow-2xl p-6 text-zinc-100">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800 mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-amber-400" />
                Editar {selectedIds.size} Lançamento(s) em Lote
              </h3>
              <button
                onClick={() => setIsBulkEditModalOpen(false)}
                disabled={isBulkProcessing}
                className="p-1 text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Selected summary */}
            <div className="p-3 bg-[#121214] border border-zinc-800 rounded-lg mb-4 text-xs">
              <div className="text-zinc-400 mb-1.5 font-semibold">
                Caixas / Picklists selecionados ({selectedIds.size}):
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {lancamentos
                  .filter(l => selectedIds.has(l.id))
                  .slice(0, 15)
                  .map(l => (
                    <span
                      key={l.id}
                      className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-[11px] text-amber-400"
                    >
                      {l.caixa}
                    </span>
                  ))}
                {selectedIds.size > 15 && (
                  <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[11px]">
                    +{selectedIds.size - 15} mais
                  </span>
                )}
              </div>
            </div>

            <form onSubmit={handleConfirmBulkEdit} className="space-y-4">
              {/* Option 1: Alter Separador */}
              <div className="p-3 rounded-lg border border-zinc-800 bg-[#121214] space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="apply-bulk-sep"
                    checked={applyBulkSep}
                    onChange={e => setApplyBulkSep(e.target.checked)}
                    className="w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer"
                  />
                  <label htmlFor="apply-bulk-sep" className="text-xs font-bold text-zinc-200 cursor-pointer">
                    Alterar Separador Responsável
                  </label>
                </div>

                {applyBulkSep && (
                  <select
                    value={bulkEditSepId}
                    onChange={e => setBulkEditSepId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#18181b] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                  >
                    {activeSeparadores.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.nome}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Option 2: Alter Observações */}
              <div className="p-3 rounded-lg border border-zinc-800 bg-[#121214] space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="apply-bulk-obs"
                    checked={applyBulkObs}
                    onChange={e => setApplyBulkObs(e.target.checked)}
                    className="w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer"
                  />
                  <label htmlFor="apply-bulk-obs" className="text-xs font-bold text-zinc-200 cursor-pointer">
                    Definir / Substituir Observações
                  </label>
                </div>

                {applyBulkObs && (
                  <input
                    type="text"
                    placeholder="Digite a observação para aplicar a todos os itens selecionados..."
                    value={bulkEditObs}
                    onChange={e => setBulkEditObs(e.target.value)}
                    className="w-full px-3 py-2 bg-[#18181b] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setIsBulkEditModalOpen(false)}
                  disabled={isBulkProcessing}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isBulkProcessing || (!applyBulkSep && !applyBulkObs)}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-md shadow-amber-500/20"
                >
                  {isBulkProcessing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Atualizando...</span>
                    </>
                  ) : (
                    <>
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Salvar Alterações ({selectedIds.size})</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BULK DELETE CONFIRMATION MODAL */}
      {isBulkDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#18181b] border border-red-500/30 rounded-xl w-full max-w-md shadow-2xl p-6 text-zinc-100">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-zinc-100">
                  Excluir {selectedIds.size} Lançamentos?
                </h3>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Tem certeza de que deseja excluir os <strong className="text-red-400 font-bold">{selectedIds.size}</strong> lançamentos selecionados? Esta ação não pode ser desfeita e removerá os dados de produtividade e ranking.
                </p>
              </div>
            </div>

            {/* Preview of boxes */}
            <div className="p-3 bg-[#121214] border border-zinc-800 rounded-lg mb-4 text-xs">
              <div className="text-zinc-400 mb-1 font-semibold">
                Caixas a serem removidas:
              </div>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {lancamentos
                  .filter(l => selectedIds.has(l.id))
                  .slice(0, 20)
                  .map(l => (
                    <span
                      key={l.id}
                      className="px-2 py-0.5 rounded bg-zinc-900 border border-red-900/40 font-mono text-[10px] text-red-300"
                    >
                      {l.caixa}
                    </span>
                  ))}
                {selectedIds.size > 20 && (
                  <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px]">
                    +{selectedIds.size - 20} mais
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsBulkDeleteModalOpen(false)}
                disabled={isBulkProcessing}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                disabled={isBulkProcessing}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-600/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                {isBulkProcessing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirmar Exclusão ({selectedIds.size})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SINGLE DELETE CONFIRMATION MODAL */}
      {lancamentoToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#18181b] border border-red-500/30 rounded-xl w-full max-w-md shadow-2xl p-6 text-zinc-100">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-zinc-100">
                  Excluir Lançamento?
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Deseja remover o lançamento da caixa <strong className="text-amber-400 font-mono">{lancamentoToDelete.caixa}</strong> ({lancamentoToDelete.itens} itens para {lancamentoToDelete.separador_nome})?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLancamentoToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-600/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir Lançamento</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default LancamentosView;
