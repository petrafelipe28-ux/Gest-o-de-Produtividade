import { safeFetchJson } from '../utils/apiUtils';
import { readScanDraft, writeScanDraft, type ScanDraft, type ScanDraftItem } from '../utils/scanDraft';
import { completeConfirmation, pendingConfirmationId } from '../utils/pendingConfirmation';
import React, { useState, useEffect, useRef, useMemo } from 'react';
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
  Cloud,
  ShieldAlert,
  Ban,
  Database,
  ArrowRight,
  SlidersHorizontal,
  ChevronDown,
  Target,
  Users,
  Settings
} from 'lucide-react';
import { Lancamento, CaixaBase, Separador, PeriodoFiltro } from '../types';
import { formatDateTimeSP, formatRelativeSP, getPeriodDates } from '../utils/dateUtils';
import { exportLancamentos } from '../utils/exportUtils';
import { playScannerBeep } from '../utils/audioUtils';

type BatchItem = ScanDraftItem;

function readLocalPreference(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

interface LancamentosViewProps {
  onOpenFiscalTiming?: () => void;
  onOpenFirebase?: () => void;
  onNavigateTab?: (tab: 'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso') => void;
}

export const LancamentosView: React.FC<LancamentosViewProps> = ({
  onOpenFiscalTiming,
  onOpenFirebase,
  onNavigateTab
}) => {
  const {
    lancamentos,
    caixasBase,
    totalCaixasBase,
    caixasBaseStats,
    separadores,
    supervisores,
    currentSupervisor,
    addLancamento,
    addLancamentoBatch,
    updateLancamento,
    deleteLancamento,
    deleteLancamentosBatch,
    updateLancamentosBatch,
    lookupCaixa,
    addToast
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
  const pendingScansRef = useRef(new Map<string, { id: string; error?: string }>());
  const [pendingScans, setPendingScans] = useState<Array<{ code: string; id: string; error?: string }>>([]);
  const publishPendingScans = () => {
    setPendingScans(Array.from(pendingScansRef.current, ([code, value]) => ({ code, ...value })));
    persistDraft();
  };

  const [lastScannedFeedback, setLastScannedFeedback] = useState<{
    caixa: string;
    itens: number;
    found: boolean;
  } | null>(null);

  // Global feedback and loading
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [duplicateBlockedError, setDuplicateBlockedError] = useState<{
    caixa: string;
    pedido: string;
    separadorOriginal?: string;
    dataOriginal?: string;
    detalhes: string;
  } | null>(null);
  const [flashDuplicateAlert, setFlashDuplicateAlert] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filters state
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('hoje');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSupervisor, setFilterSupervisor] = useState<string>('todos');
  const [filterSeparador, setFilterSeparador] = useState<string>('todos');
  const [filterOnlyDuplicates, setFilterOnlyDuplicates] = useState<boolean>(false);
  const [batchFilterOnlyDuplicates, setBatchFilterOnlyDuplicates] = useState<boolean>(false);

  // Operational Indicators State (WMS Clean Operation)
  const [showTechnicalPanel, setShowTechnicalPanel] = useState<boolean>(false);
  const [pedidosPendentes, setPedidosPendentes] = useState<number>(() => {
    const saved = readLocalPreference('wms_pedidos_pendentes');
    return saved ? Number(saved) : 1250;
  });
  const [metaPorColaborador, setMetaPorColaborador] = useState<number>(() => {
    const saved = readLocalPreference('wms_meta_colaborador');
    return saved ? Number(saved) : 150;
  });
  const [isEditingOperationalConfig, setIsEditingOperationalConfig] = useState<boolean>(false);
  const [tempPendentes, setTempPendentes] = useState<number>(1250);
  const [tempMeta, setTempMeta] = useState<number>(150);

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

  // Refs síncronos para conferência instantânea em milissegundos (evita atraso de ciclo do React e rajadas de leitor)
  const batchItemsRef = useRef<BatchItem[]>([]);
  const submittingBatchRef = useRef(false);
  const retryBatchRef = useRef<(Omit<NonNullable<ScanDraft['retry']>, 'ids'> & { ids: Set<string> }) | null>(null);
  const lancamentosRef = useRef<Lancamento[]>([]);
  const isSubmittingSingleRef = useRef<boolean>(false);
  const scanLockRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  const draftOwnerRef = useRef('');
  const draftReadyRef = useRef(false);
  const draftFieldsRef = useRef({ separadorId: '', observacoes: '' });
  const [draftReady, setDraftReady] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  // Save synchronously before accepting another scan or sending a confirmation.
  // A local draft is not a confirmed server record or a remote backup.
  function persistDraft(): boolean {
    if (!draftReadyRef.current || !draftOwnerRef.current) return false;
    try {
      const retry = retryBatchRef.current;
      writeScanDraft(localStorage, {
        version: 1, owner: draftOwnerRef.current, savedAt: new Date().toISOString(),
        ...draftFieldsRef.current, items: batchItemsRef.current,
        pending: Array.from(pendingScansRef.current, ([code, value]) => ({code, ...value})),
        retry: retry ? {...retry, ids: [...retry.ids]} : null
      });
      setDraftError(null);
      return true;
    } catch {
      setDraftError('Não foi possível salvar a fila neste navegador. Novas bipagens e confirmações estão bloqueadas. Preserve esta aba, libere espaço e tente salvar novamente.');
      return false;
    }
  }
  const publishBatchItems = () => {
    setBatchItems(batchItemsRef.current);
    persistDraft();
  };
  const changeBatchSeparador = (id: string) => {
    setBatchSeparadorId(id);
    draftFieldsRef.current.separadorId = id;
    persistDraft();
  };
  const changeBatchObs = (value: string) => {
    setBatchObs(value);
    draftFieldsRef.current.observacoes = value;
    persistDraft();
  };

  useEffect(() => {
    const owner = currentSupervisor?.id;
    let disposed = false;
    let release: (() => void) | undefined;
    draftReadyRef.current = false;
    draftOwnerRef.current = '';
    setDraftReady(false);
    setDraftRestored(false);
    setDraftError(null);
    batchItemsRef.current = [];
    pendingScansRef.current.clear();
    retryBatchRef.current = null;
    setBatchItems([]);
    setPendingScans([]);
    setBatchObs('');
    if (!owner) return;
    if (!navigator.locks) {
      setDraftError('Abra o sistema no Google Chrome atualizado, pelo endereço HTTPS, para proteger a fila entre abas.');
      return;
    }
    void navigator.locks.request('cd-scan-queue:' + owner, {ifAvailable: true}, async lock => {
      if (disposed) return;
      if (!lock) {
        setDraftError('A fila desta conta está aberta em outra aba. Feche a outra aba e recarregue esta página.');
        return;
      }
      try {
        const draft = readScanDraft(localStorage, owner);
        // Probe storage even when the queue is empty (private mode/quota failures).
        const probe = 'cd_scan_probe:' + owner;
        localStorage.setItem(probe, '1');
        localStorage.removeItem(probe);
        draftOwnerRef.current = owner;
        draftFieldsRef.current = {
          separadorId: draft?.separadorId || '', observacoes: draft?.observacoes || ''
        };
        if (draft) {
          batchItemsRef.current = draft.items;
          retryBatchRef.current = draft.retry ? {...draft.retry, ids: new Set(draft.retry.ids)} : null;
          pendingScansRef.current = new Map(draft.pending.map(p => [p.code, {
            id: p.id, error: p.error || 'Consulta interrompida. Tente novamente antes de confirmar.'
          }]));
          setBatchItems(draft.items);
          setPendingScans(Array.from(pendingScansRef.current, ([code, value]) => ({code, ...value})));
          setBatchSeparadorId(draft.separadorId);
          setBatchObs(draft.observacoes);
          setDraftRestored(true);
        }
        draftReadyRef.current = true;
        setDraftReady(true);
      } catch {
        setDraftError('A fila salva não pôde ser recuperada. Ela foi preservada. Não limpe os dados do navegador; solicite suporte.');
      }
      await new Promise<void>(resolve => { release = resolve; });
    }).catch(() => {
      if (!disposed) setDraftError('Não foi possível proteger a fila. Recarregue a página antes de bipar.');
    });
    return () => {
      disposed = true;
      draftReadyRef.current = false;
      draftOwnerRef.current = '';
      release?.();
    };
  }, [currentSupervisor?.id]);

  // Mantém os refs sempre sincronizados em tempo real com o estado
  useEffect(() => {
    lancamentosRef.current = lancamentos;
  }, [lancamentos]);

  // Active pickers sorted alphabetically (memoizado para evitar re-render loop)
  const activeSeparadores = useMemo(() => {
    return separadores
      .filter(s => s.ativo)
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [separadores]);

  // Auto-select active separador on mount and keep persisted
  useEffect(() => {
    if (activeSeparadores.length > 0) {
      const saved = readLocalPreference('last_active_separador_id');
      const foundSaved = saved && activeSeparadores.find(s => s.id === saved);
      const defaultId = foundSaved ? foundSaved.id : activeSeparadores[0].id;

      if (!selectedSeparadorId) {
        setSelectedSeparadorId(defaultId);
      }
      if (!batchSeparadorId) {
        changeBatchSeparador(defaultId);
      }
    }
    if (draftReadyRef.current && batchSeparadorId && !draftFieldsRef.current.separadorId) {
      draftFieldsRef.current.separadorId = batchSeparadorId;
      persistDraft();
    }
  }, [activeSeparadores, draftReady, batchSeparadorId]);

  const handleSelectSeparador = (id: string) => {
    setSelectedSeparadorId(id);
    changeBatchSeparador(id);
    try { localStorage.setItem('last_active_separador_id', id); } catch { /* Draft storage reports the actionable error. */ }
  };

  // Comparador e normalizador rigoroso para detecção de duplicidades
  const areCodesMatching = (codeA: string | undefined | null, codeB: string | undefined | null): boolean => {
    if (!codeA || !codeB) return false;
    // Remove caracteres de controle do leitor de código de barras e espaços
    const cleanStr = (s: any) => String(s || '').replace(/[\x00-\x1F\x7F]/g, '').trim().toUpperCase();
    const a = cleanStr(codeA);
    const b = cleanStr(codeB);
    if (!a || !b) return false;
    if (a === b) return true;

    // Desconsidera placeholders genéricos
    if (a === 'PED-000' || b === 'PED-000' || a === 'PED-' || b === 'PED-') return false;

    // Compara removendo prefixos usuais (CX-, PED-, BOX-, CAIXA-, PEDIDO-)
    const stripPrefix = (str: string) => str.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
    const stripA = stripPrefix(a);
    const stripB = stripPrefix(b);
    if (stripA && stripB && stripA === stripB) return true;

    // Compara apenas dígitos numéricos se ambos possuírem dígitos
    const digA = stripA.replace(/\D/g, '');
    const digB = stripB.replace(/\D/g, '');
    if (digA && digB) {
      if (digA === digB) return true;
      if (digA.replace(/^0+/, '') === digB.replace(/^0+/, '')) return true;
    }

    return false;
  };

  // Mapa de busca ultra-rápido com suporte a códigos com ou sem prefixo
  const caixasMap = React.useMemo(() => {
    const map = new Map<string, CaixaBase>();
    caixasBase.forEach(c => {
      if (c.caixa) {
        const norm = String(c.caixa).trim().toUpperCase();
        map.set(norm, c);
        const strip = norm.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
        if (strip) map.set(strip, c);
      }
      if (c.pedido) {
        const norm = String(c.pedido).trim().toUpperCase();
        map.set(norm, c);
        const strip = norm.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
        if (strip) map.set(strip, c);
      }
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

  // Cache dinâmico para caixas consultadas via API/Firestore que não estavam na página inicial da paginação
  const dynamicCaixasRef = React.useRef<Map<string, CaixaBase>>(new Map());

  // Helper para verificar duplicidade contra lançamentos já salvos (combina SEMPRE estado e ref síncrono)
  const findDuplicateInDb = (caixaCode: string, pedidoCode?: string): Lancamento | undefined => {
    const cleanCaixa = caixaCode.trim().toUpperCase();
    const cleanPedido = pedidoCode ? pedidoCode.trim().toUpperCase() : '';

    const baseBox = caixasMap.get(cleanCaixa) || (cleanPedido ? caixasMap.get(cleanPedido) : undefined);
    const knownCaixa = baseBox?.caixa?.trim().toUpperCase();
    const knownPedido = baseBox?.pedido?.trim().toUpperCase();

    // Combina SEMPRE todos os lançamentos do estado do app e do ref local síncrono sem deixar nenhum de fora
    const combinedMap = new Map<string, Lancamento>();
    (lancamentos || []).forEach(l => combinedMap.set(l.id, l));
    (lancamentosRef.current || []).forEach(l => combinedMap.set(l.id, l));
    const list = Array.from(combinedMap.values());

    return list.find(l => {
      const lCaixa = l.caixa.trim().toUpperCase();
      const lPedido = l.pedido ? l.pedido.trim().toUpperCase() : '';

      // 1. Confronto Caixa <-> Caixa
      if (areCodesMatching(cleanCaixa, lCaixa)) return true;
      if (knownCaixa && areCodesMatching(knownCaixa, lCaixa)) return true;

      // 2. Confronto Pedido <-> Pedido
      if (cleanPedido && areCodesMatching(cleanPedido, lPedido)) return true;
      if (knownPedido && areCodesMatching(knownPedido, lPedido)) return true;

      // 3. Cruzamento Caixa <-> Pedido (caso operador tenha bipado o código de barras do pedido)
      if (areCodesMatching(cleanCaixa, lPedido)) return true;
      if (cleanPedido && areCodesMatching(cleanPedido, lCaixa)) return true;
      if (knownCaixa && areCodesMatching(knownCaixa, lPedido)) return true;
      if (knownPedido && areCodesMatching(knownPedido, lCaixa)) return true;

      return false;
    });
  };

  // Helper para verificar duplicidade contra a fila de conferência em lote atual (combina fila do estado e ref síncrono)
  const findDuplicateInBatch = (caixaCode: string, pedidoCode?: string): BatchItem | undefined => {
    const cleanCaixa = caixaCode.trim().toUpperCase();
    const cleanPedido = pedidoCode ? pedidoCode.trim().toUpperCase() : '';

    const baseBox = caixasMap.get(cleanCaixa) || (cleanPedido ? caixasMap.get(cleanPedido) : undefined);
    const knownCaixa = baseBox?.caixa?.trim().toUpperCase();
    const knownPedido = baseBox?.pedido?.trim().toUpperCase();

    // Combina a fila do estado e a fila síncrona
    const combinedMap = new Map<string, BatchItem>();
    (batchItems || []).forEach(item => combinedMap.set(item.tempId, item));
    (batchItemsRef.current || []).forEach(item => combinedMap.set(item.tempId, item));
    const list = Array.from(combinedMap.values());

    return list.find(item => {
      const itemCaixa = item.caixa.trim().toUpperCase();
      const itemPedido = item.pedido ? item.pedido.trim().toUpperCase() : '';

      // 1. Confronto Caixa <-> Caixa
      if (areCodesMatching(cleanCaixa, itemCaixa)) return true;
      if (knownCaixa && areCodesMatching(knownCaixa, itemCaixa)) return true;

      // 2. Confronto Pedido <-> Pedido
      if (cleanPedido && areCodesMatching(cleanPedido, itemPedido)) return true;
      if (knownPedido && areCodesMatching(knownPedido, itemPedido)) return true;

      // 3. Cruzamento Caixa <-> Pedido
      if (areCodesMatching(cleanCaixa, itemPedido)) return true;
      if (cleanPedido && areCodesMatching(cleanPedido, itemCaixa)) return true;
      if (knownCaixa && areCodesMatching(knownCaixa, itemPedido)) return true;
      if (knownPedido && areCodesMatching(knownPedido, itemCaixa)) return true;

      return false;
    });
  };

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
        const targetPedido = result?.caixa?.pedido || `PED-${clean.replace(/\D/g, '') || clean}`;
        
        // Verifica se já foi bipado anteriormente
        const dupInDb = findDuplicateInDb(clean, targetPedido);
        if (dupInDb) {
          playScannerBeep('error');
          setFlashDuplicateAlert(true);
          setDuplicateBlockedError({
            caixa: clean,
            pedido: dupInDb.pedido,
            separadorOriginal: dupInDb.separador_nome,
            dataOriginal: new Date(dupInDb.data).toLocaleString('pt-BR'),
            detalhes: `DUPLICIDADE BLOQUEADA: O Pedido "${dupInDb.pedido}" (Caixa "${clean}") já foi registrado por ${dupInDb.separador_nome} às ${new Date(dupInDb.data).toLocaleTimeString('pt-BR')}. O segundo bip foi descartado automaticamente e o primeiro registro permanece mantido com segurança.`
          });
          addToast({
            title: 'DUPLICIDADE BLOQUEADA',
            message: `Caixa ${clean} (Pedido ${dupInDb.pedido}) já bipada por ${dupInDb.separador_nome}. Duplicidade bloqueada.`,
            type: 'error'
          });
          setIsDuplicateWarning(true);
          setDuplicateHistory([dupInDb]);
          setLookupFeedback(`ERRO: Caixa/Pedido já lançado anteriormente por ${dupInDb.separador_nome}. Duplicidade bloqueada.`);
          setCaixaInput('');
          setPedidoInput('');
          setItensInput('');
          setFoundCaixa(null);
          singleCaixaInputRef.current?.focus();
          return;
        }

        if (result && result.found && result.caixa) {
          setFoundCaixa(result.caixa);
          setPedidoInput(result.caixa.pedido);
          setItensInput(result.caixa.itens);
          setDuplicateBlockedError(null);
          setIsDuplicateWarning(false);
          setDuplicateHistory([]);
          setLookupFeedback(
            `Localizado na Base: Pedido ${result.caixa.pedido} • ${result.caixa.itens} itens${result.caixa.rota ? ` • Rota: ${result.caixa.rota}` : ''}${result.caixa.cep_entrega ? ` • CEP: ${result.caixa.cep_entrega}` : ''}`
          );
        } else if (result?.error) {
          setFoundCaixa(null);
          setDuplicateBlockedError(null);
          setIsDuplicateWarning(false);
          setDuplicateHistory([]);
          setLookupFeedback(`⚠️ Falha de comunicação com o servidor ao consultar caixa: ${result.error}`);
        } else {
          setFoundCaixa(null);
          setDuplicateBlockedError(null);
          setIsDuplicateWarning(false);
          setDuplicateHistory([]);
          setLookupFeedback('Caixa não encontrada na Base Geral. Preencha o pedido e itens manualmente.');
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
    if (isSubmittingSingleRef.current) return;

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

    const finalPedido = pedidoInput.trim() || (foundCaixa ? foundCaixa.pedido : `PED-${cleanCaixa.replace(/\D/g, '') || cleanCaixa}`);
    const finalItens = typeof itensInput === 'number' && itensInput > 0 ? itensInput : (foundCaixa?.itens || 1);

    // IMPEDE DUPLICIDADE: Verifica se já foi bipado anteriormente no banco
    const existing = findDuplicateInDb(cleanCaixa, finalPedido);
    if (existing) {
      playScannerBeep('error');
      setFlashDuplicateAlert(true);
      setDuplicateBlockedError({
        caixa: cleanCaixa,
        pedido: existing.pedido,
        separadorOriginal: existing.separador_nome,
        dataOriginal: new Date(existing.data).toLocaleString('pt-BR'),
        detalhes: `DUPLICIDADE BLOQUEADA: O Pedido "${existing.pedido}" (Caixa "${cleanCaixa}") já foi registrado por ${existing.separador_nome} às ${new Date(existing.data).toLocaleTimeString('pt-BR')}. A duplicidade foi bloqueada e descartada automaticamente. O primeiro registro permanece mantido com segurança.`
      });
      addToast({
        title: 'DUPLICIDADE BLOQUEADA',
        message: `Caixa ${cleanCaixa} (Pedido ${existing.pedido}) já bipada por ${existing.separador_nome}. Bip duplicado bloqueado.`,
        type: 'error'
      });

      // Limpa os campos imediatamente para a próxima leitura e descarta a duplicidade
      setCaixaInput('');
      setPedidoInput('');
      setItensInput('');
      setFoundCaixa(null);
      if (singleCaixaInputRef.current) singleCaixaInputRef.current.value = '';
      singleCaixaInputRef.current?.focus();
      return;
    }

    isSubmittingSingleRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    setDuplicateBlockedError(null);

    try {
      const result = await addLancamento({
        caixa: cleanCaixa,
        separador_id: sepId,
        pedido: finalPedido,
        itens: finalItens,
        observacoes: observacoesInput.trim() || undefined
      });

      // Atualiza imediatamente o ref síncrono para que o próximo bip já encontre este lançamento
      if (result?.lancamento) {
        lancamentosRef.current = [result.lancamento, ...lancamentosRef.current];
      }

      playScannerBeep('success');
      const sep = separadores.find(s => s.id === sepId);
      const sepName = sep ? sep.nome : 'Separador';

      setSaveSuccess(
        `Caixa ${result.lancamento.caixa} (${finalItens} itens) registrada com sucesso para ${sepName}.`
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
      if (singleCaixaInputRef.current) singleCaixaInputRef.current.value = '';

      singleCaixaInputRef.current?.focus();
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      playScannerBeep('error');
      const msg = err.message || '';
      if (msg.includes('DUPLICIDADE') || msg.includes('já foi bipado') || err.statusCode === 409) {
        setFlashDuplicateAlert(true);
        setDuplicateBlockedError({
          caixa: cleanCaixa,
          pedido: finalPedido,
          detalhes: msg
        });
      } else {
        setSaveError(msg || 'Erro ao registrar lançamento no Firebase');
      }
      // Garante a limpeza do campo mesmo em caso de erro para não travar o operador
      setCaixaInput('');
      if (singleCaixaInputRef.current) singleCaixaInputRef.current.value = '';
      singleCaixaInputRef.current?.focus();
    } finally {
      isSubmittingSingleRef.current = false;
      setSaving(false);
    }
  };

  // -------------------------------------------------------------
  // BATCH SCANNING FUNCTIONS COM RESOLUÇÃO COMPLETA DA BASE GERAL
  // -------------------------------------------------------------
  const findCaixaLocally = (rawCode: string): CaixaBase | undefined => {
    const clean = rawCode.trim().toUpperCase();
    let matched = caixasMap.get(clean) || dynamicCaixasRef.current.get(clean);
    if (!matched) {
      const stripped = clean.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
      if (stripped) {
        matched = caixasMap.get(stripped) || dynamicCaixasRef.current.get(stripped);
      }
    }
    return matched;
  };

  const resolveAndProcessCaixaCode = async (rawCode: string): Promise<BatchItem> => {
    const clean = rawCode.trim().toUpperCase();
    let jaLancada = lancamentosSet.has(clean);

    // 1. Procura na memória local da página ou no cache dinâmico
    let matched = findCaixaLocally(clean);

    // 2. Se não encontrar na página atual (devido à paginação), consulta a API / Firestore que possui toda a base oficial
    if (!matched) {
      const lookupRes = await lookupCaixa(clean);
      if (lookupRes.error) {
        // Falha real de conexão ou servidor - NUNCA transformar em Avulso!
        throw new Error(lookupRes.error);
      }
      jaLancada = jaLancada || Boolean(lookupRes.jaLancada);
      if (lookupRes.found && lookupRes.caixa) {
        matched = lookupRes.caixa;
        dynamicCaixasRef.current.set(clean, matched);
        dynamicCaixasRef.current.set(matched.caixa.toUpperCase(), matched);
        if (matched.pedido) dynamicCaixasRef.current.set(matched.pedido.toUpperCase(), matched);
      }
    }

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
      // 3. Somente cria avulso quando realmente NÃO existir em nenhum lugar da Base Geral / Firestore
      return {
        tempId: `${clean}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        caixa: clean,
        pedido: `PED-${clean.replace(/\D/g, '') || clean}`,
        itens: 1,
        origem: 'manual',
        jaLancada
      };
    }
  };

  const processCaixaCode = (rawCode: string): BatchItem => {
    const clean = rawCode.trim().toUpperCase();
    const matched = findCaixaLocally(clean);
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
        pedido: `PED-${clean.replace(/\D/g, '') || clean}`,
        itens: 1,
        origem: 'manual',
        jaLancada
      };
    }
  };

  // Função centralizada para adicionar picklist/caixa na fila em lote com verificação rigorosa de duplicidade
  const handleAddBatchCode = async (rawCode: string) => {
    const now = Date.now();
    const code = String(rawCode || '').replace(/[\x00-\x1F\x7F]/g, '').trim();
    if (!code || saving || !draftReadyRef.current || !persistDraft()) return;
    const owner = draftOwnerRef.current;
    if (code.length > 100 || batchItemsRef.current.length + pendingScansRef.current.size >= 5000) {
      setSaveError(code.length > 100 ? 'O código deve ter no máximo 100 caracteres.' : 'O limite da fila foi atingido. Confirme ou revise o lote antes de continuar.');
      return;
    }

    const clean = code.toUpperCase();

    const sepId = batchSeparadorId || selectedSeparadorId || activeSeparadores[0]?.id;
    if (!sepId) {
      playScannerBeep('error');
      setSaveError('Selecione o separador de pedidos responsável antes de bipar.');
      return;
    }

    // Repetições conhecidas são respondidas antes de qualquer chamada de rede.
    const queued = findDuplicateInBatch(clean);
    const saved = findDuplicateInDb(clean);
    if (queued || saved || pendingScansRef.current.has(clean)) {
      playScannerBeep('error');
      setFlashDuplicateAlert(true);
      const original = queued || saved;
      if (original) {
        const duplicate: BatchItem = {
          tempId: crypto.randomUUID(), caixa: original.caixa, pedido: original.pedido,
          itens: original.itens, origem: queued?.origem || 'base', jaLancada: true
        };
        batchItemsRef.current = [duplicate, ...batchItemsRef.current];
        publishBatchItems();
      }
      setDuplicateBlockedError({ caixa: original?.caixa || clean, pedido: original?.pedido || 'Em consulta',
        detalhes: original ? 'Código duplicado identificado na fila ou nos lançamentos já carregados.' : 'Este código já está sendo consultado. Aguarde o resultado.' });
      return;
    }

    const scanId = crypto.randomUUID();
    pendingScansRef.current.set(clean, { id: scanId });
    publishPendingScans();
    // A resposta só pertence à fila se a consulta não foi removida/limpa.
    let newItem: BatchItem;
    try {
      newItem = await resolveAndProcessCaixaCode(code);
    } catch (lookupErr: any) {
      if (draftOwnerRef.current !== owner || pendingScansRef.current.get(clean)?.id !== scanId) return;
      const message = lookupErr?.message || 'Falha na consulta. Tente novamente.';
      pendingScansRef.current.set(clean, { id: scanId, error: message });
      publishPendingScans();
      playScannerBeep('error');
      addToast({ title: 'FALHA DE COMUNICAÇÃO', message: `Caixa ${clean}: ${message}. Não foi registrada como avulsa.`, type: 'error' });
      return;
    }
    if (draftOwnerRef.current !== owner || pendingScansRef.current.get(clean)?.id !== scanId) return;
    pendingScansRef.current.delete(clean);
    publishPendingScans();
    const targetCaixa = newItem.caixa;
    const targetPedido = newItem.pedido;

    // 1. CHECAGEM ANTI-REPETIÇÃO RÁPIDA (se bipar o mesmo código duas vezes em menos de 1.5s)
    if (scanLockRef.current.code === clean && (now - scanLockRef.current.time) < 1500) {
      playScannerBeep('error');
      setFlashDuplicateAlert(true);
      const sep = activeSeparadores.find(s => s.id === sepId);
      setDuplicateBlockedError({
        caixa: clean,
        pedido: targetPedido,
        separadorOriginal: sep ? sep.nome : 'Separador Atual',
        dataOriginal: 'Acabou de ser bipado nesta conferência',
        detalhes: `BIP DUPLICADO BLOQUEADO: A caixa "${clean}" acabou de ser bipada e já está na fila de conferência. O segundo bip foi descartado automaticamente.`
      });

      addToast({
        title: 'DUPLICIDADE BLOQUEADA',
        message: `A caixa ${clean} já foi bipada. O segundo bip foi descartado automaticamente.`,
        type: 'error'
      });

      setLastScannedFeedback(null);
      setSaveSuccess(null);
      batchScanInputRef.current?.focus();
      return;
    }

    // 2. CHECAGEM DE DUPLICIDADE CONTRA LANÇAMENTOS JÁ SALVOS NO BANCO/FIREBASE
    const duplicateInDb = findDuplicateInDb(clean, targetPedido) || findDuplicateInDb(targetCaixa, targetPedido);
    // 3. CHECAGEM DE DUPLICIDADE CONTRA A FILA ATUAL (LOTE PENDENTE)
    const duplicateInBatch = findDuplicateInBatch(clean, targetPedido) || findDuplicateInBatch(targetCaixa, targetPedido);

    if (duplicateInDb || duplicateInBatch || newItem.jaLancada) {
      // SOM DE ERRO INDUSTRIAL NO LEITOR
      playScannerBeep('error');
      setFlashDuplicateAlert(true);

      const originalSep = duplicateInDb
        ? duplicateInDb.separador_nome
        : (activeSeparadores.find(s => s.id === sepId)?.nome || 'Separador atual');

      const originalData = duplicateInDb
        ? new Date(duplicateInDb.data).toLocaleString('pt-BR')
        : 'Já inserido na fila de conferência';

      const originalPed = duplicateInDb ? duplicateInDb.pedido : (duplicateInBatch ? duplicateInBatch.pedido : targetPedido);
      const originalCx = duplicateInDb ? duplicateInDb.caixa : (duplicateInBatch ? duplicateInBatch.caixa : targetCaixa);

      // Adiciona na fila com jaLancada=true para aparecer em VERMELHO destacado na fila de bipados
      const dupItem = { ...newItem, jaLancada: true };
      batchItemsRef.current = [dupItem, ...batchItemsRef.current];
      publishBatchItems();

      setDuplicateBlockedError({
        caixa: originalCx,
        pedido: originalPed,
        separadorOriginal: originalSep,
        dataOriginal: originalData,
        detalhes: `ITEM DUPLICADO: O Pedido "${originalPed}" (Caixa "${originalCx}") já foi registrado anteriormente e está destacado na fila.`
      });

      addToast({
        title: 'DUPLICADO',
        message: `Caixa ${originalCx} (Pedido ${originalPed}) identificada como duplicada na fila.`,
        type: 'error'
      });

      // Limpa feedbacks de sucesso anteriores
      setLastScannedFeedback(null);
      setSaveSuccess(null);

      // Limpa o input no DOM e no state para o operador continuar bipando o próximo pedido
      batchScanInputRef.current?.focus();
      return;
    }

    // Registra o lock para o código atual
    scanLockRef.current = { code: clean, time: now };

    // Se é um código único e válido:
    playScannerBeep('success');

    // ATUALIZA O REF SÍNCRONO IMEDIATAMENTE antes do próximo bip
    batchItemsRef.current = [newItem, ...batchItemsRef.current];
    publishBatchItems();

    setDuplicateBlockedError(null);
    setLastScannedFeedback({
      caixa: newItem.caixa,
      itens: newItem.itens,
      found: newItem.origem === 'base'
    });
    batchScanInputRef.current?.focus();
    setTimeout(() => setLastScannedFeedback(null), 3500);
  };

  // Continuous scanner: adds to batch queue on Enter/Beep
  const handleBatchScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = (e.currentTarget.value || batchScanInput).trim();
      e.currentTarget.value = '';
      setBatchScanInput('');
      if (val) {
        handleAddBatchCode(val);
      }
    }
  };

  // Process pasted list of picklists with automatic duplicate exclusion
  const handleProcessPastedCodes = async () => {
    if (!batchPasteInput.trim() || !draftReadyRef.current || !persistDraft()) return;

    // Split by newlines, tabs, commas, or spaces
    const codes = batchPasteInput
      .split(/[\n\r,\t; ]+/)
      .map(c => c.trim().toUpperCase())
      .filter(c => c.length > 0);

    if (codes.length === 0) return;

    const sepId = batchSeparadorId || selectedSeparadorId || activeSeparadores[0]?.id;
    if (!sepId) {
      playScannerBeep('error');
      setSaveError('Selecione o Separador de Pedidos Responsável antes de processar as caixas.');
      return;
    }

    for (const code of codes) {
      if (!draftReadyRef.current || draftOwnerRef.current !== currentSupervisor?.id) return;
      await handleAddBatchCode(code);
    }

    setBatchPasteInput('');
    setShowPasteArea(false);
    batchScanInputRef.current?.focus();
  };

  const handleRemoveBatchItem = (tempId: string) => {
    if (!draftReadyRef.current) return;
    if (retryBatchRef.current?.ids.has(tempId)) {
      setSaveError('Confirme novamente o lote pendente antes de remover suas caixas.');
      return;
    }
    batchItemsRef.current = batchItemsRef.current.filter(item => item.tempId !== tempId);
    publishBatchItems();
  };

  const handleClearBatch = () => {
    if (!draftReadyRef.current) return;
    if (retryBatchRef.current) {
      setSaveError('Confirme novamente o lote pendente antes de limpar a fila.');
      return;
    }
    pendingScansRef.current.clear();
    publishPendingScans();
    batchItemsRef.current = [];
    publishBatchItems();
    setLastScannedFeedback(null);
  };

  const handleConfirmBatchLaunch = async () => {
    if (submittingBatchRef.current || saving || !draftReadyRef.current || !persistDraft()) return;
    const owner = draftOwnerRef.current;
    const submitted = batchItemsRef.current;
    if (!retryBatchRef.current && pendingScansRef.current.size > 0) {
      setSaveError('Aguarde as consultas e resolva ou remova as caixas com erro antes de confirmar.');
      return;
    }
    if (submitted.length === 0) {
      setSaveError('Nenhum picklist na fila para lançar. Bipe ao menos uma caixa antes de confirmar.');
      return;
    }

    const sepId = retryBatchRef.current?.sepId || batchSeparadorId || selectedSeparadorId || activeSeparadores[0]?.id;
    if (!sepId) {
      playScannerBeep('error');
      setSaveError('Por favor, selecione o Separador de Pedidos Responsável no campo "1. Separador" antes de confirmar o lote.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    setDuplicateBlockedError(null);

    submittingBatchRef.current = true;
    let attempt = retryBatchRef.current;
    try {
      const payload = attempt?.payload || submitted.map(item => ({
        separador_id: sepId,
        caixa: item.caixa,
        pedido: item.pedido,
        itens: item.itens,
        observacoes: batchObs.trim() || undefined
      }));

      attempt ??= { ids: new Set(submitted.map(item => item.tempId)), sepId, payload };
      retryBatchRef.current = attempt;
      // A draft from PR #19 may still have its confirmation ID in the previous storage key.
      const confirmationId = attempt.confirmationId ?? pendingConfirmationId('batch', { entries: payload, actorId: owner }, owner);
      attempt.confirmationId = confirmationId;
      if (!persistDraft()) return;
      const res = await addLancamentoBatch(payload, confirmationId);
      if (draftOwnerRef.current !== owner || retryBatchRef.current !== attempt) return;

      const queued = batchItemsRef.current;
      batchItemsRef.current = queued.filter(item => !attempt.ids.has(item.tempId));
      retryBatchRef.current = null;
      if (!persistDraft()) {
        batchItemsRef.current = queued;
        retryBatchRef.current = attempt;
        setSaveError('O servidor confirmou o lote. Salve a fila neste navegador e confirme novamente para recuperar o mesmo recibo.');
        return;
      }
      setBatchItems(batchItemsRef.current);
      completeConfirmation('batch', confirmationId, owner);

      // Sincroniza imediatamente o ref com os novos lançamentos confirmados
      if (res?.lancamentos && res.lancamentos.length > 0) {
        lancamentosRef.current = [...res.lancamentos, ...lancamentosRef.current];
      }

      playScannerBeep(res.totalInserted > 0 ? 'success' : 'error');
      const sep = separadores.find(s => s.id === sepId);
      const sepName = sep ? sep.nome : 'Separador';

      if (res.duplicatesCount && res.duplicatesCount > 0) {
        setDuplicateBlockedError({
          caixa: 'Lote Parcial',
          pedido: `${res.duplicatesCount} duplicidade(s) descartada(s)`,
          detalhes: `${res.duplicatesCount} duplicidade(s) foram detectadas e descartadas automaticamente. Apenas os ${res.totalInserted} pedidos originais foram gravados com sucesso.`
        });
      }

      setSaveSuccess(
        res.totalInserted > 0 ? `Lote de ${res.totalInserted} caixas gravado com sucesso para ${sepName}.` : 'Nenhuma caixa nova foi gravada. Todas as entradas já estavam registradas.'
      );

      if (!batchItemsRef.current.length && !pendingScansRef.current.size) {
        changeBatchObs('');
        setLastScannedFeedback(null);
      }
      batchScanInputRef.current?.focus();
      setTimeout(() => setSaveSuccess(null), 6000);
    } catch (err: any) {
      if (draftOwnerRef.current !== owner || retryBatchRef.current !== attempt) return;
      // A definitive rejection permits editing. A timeout or expired session retries the exact same payload.
      if ([400, 409, 422].includes(err.status)) retryBatchRef.current = null;
      persistDraft();
      playScannerBeep('error');
      setSaveError(retryBatchRef.current ? (err.message || 'Confirmação indisponível.') + ' Confirme novamente para recuperar o mesmo lote.' : (err.message || 'Erro ao lançar lote de picklists no Firebase'));
    } finally {
      submittingBatchRef.current = false;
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
      setSaveSuccess(`${res.deletedCount || idsArray.length} lançamentos excluídos com sucesso.`);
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
      setSaveSuccess(`${res.updatedCount || idsArray.length} lançamentos atualizados com sucesso.`);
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

  const historyKey = JSON.stringify([startDate, endDate, filterSeparador, currentSupervisor?.email]);
  const [history, setHistory] = useState<{ key: string; rows: Lancamento[] } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyRetry, setHistoryRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError(null);
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    const debounce = window.setTimeout(async () => {
      try {
        // The server filters its complete collection; never filter only the initial 50 rows.
        const params = new URLSearchParams({ all: 'true' });
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
        if (filterSeparador !== 'todos') params.set('separadorId', filterSeparador);
        const rows = await safeFetchJson<Lancamento[]>(`/api/lancamentos?${params}`, { signal: controller.signal });
        if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string')) throw new Error('Resposta incompleta');
        if (!disposed) setHistory({ key: historyKey, rows });
      } catch {
        if (!disposed) setHistoryError('Não foi possível consultar os lançamentos. Tente novamente.');
      } finally {
        window.clearTimeout(timeout);
        if (!disposed) setHistoryLoading(false);
      }
    }, 150);
    return () => { disposed = true; controller.abort(); window.clearTimeout(timeout); window.clearTimeout(debounce); };
  }, [historyKey, lancamentos, historyRetry]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setHistoryRetry(n => n + 1); };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const historyReady = !historyLoading && !historyError && history?.key === historyKey;

  const baseFilteredLancamentos = React.useMemo(() => {
    return (historyReady ? history!.rows : []).filter(l => {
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
  }, [history, historyReady, startDate, endDate, filterSupervisor, filterSeparador, searchTerm]);

  // Agrupamento O(N) de alta performance por número de pedido para detectar duplicidades
  const { duplicateOrdersSet, duplicateOrdersCount, orderOccurrencesMap } = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of baseFilteredLancamentos) {
      const p = (l.pedido || '').trim().toUpperCase();
      if (p) {
        counts.set(p, (counts.get(p) || 0) + 1);
      }
    }

    const dupSet = new Set<string>();
    for (const [pedido, count] of counts.entries()) {
      if (count > 1) {
        dupSet.add(pedido);
      }
    }

    return {
      duplicateOrdersSet: dupSet,
      duplicateOrdersCount: dupSet.size,
      orderOccurrencesMap: counts
    };
  }, [baseFilteredLancamentos]);

  // Aplica filtro visual de "Mostrar apenas duplicados"
  const filteredLancamentos = React.useMemo(() => {
    if (!filterOnlyDuplicates) return baseFilteredLancamentos;
    return baseFilteredLancamentos.filter(l => {
      const p = (l.pedido || '').trim().toUpperCase();
      return p && duplicateOrdersSet.has(p);
    });
  }, [baseFilteredLancamentos, filterOnlyDuplicates, duplicateOrdersSet]);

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

  // Batch queue calculations & duplicate detection
  const batchTotalItems = batchItems.reduce((acc, i) => acc + i.itens, 0);

  const { batchDuplicateOrdersSet, batchDuplicateOrdersCount, batchOrderOccurrencesMap } = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of batchItems) {
      const p = (item.pedido || '').trim().toUpperCase();
      if (p) {
        counts.set(p, (counts.get(p) || 0) + 1);
      }
    }

    const dupSet = new Set<string>();
    for (const [pedido, count] of counts.entries()) {
      if (count > 1) {
        dupSet.add(pedido);
      }
    }

    return {
      batchDuplicateOrdersSet: dupSet,
      batchDuplicateOrdersCount: dupSet.size,
      batchOrderOccurrencesMap: counts
    };
  }, [batchItems]);

  // Recompute queue badges only when actual queue/launch data changes, not on every render.
  const duplicateFlags = useMemo(() => {
    const flags = new Map<string, boolean>();
    for (const item of batchItems) {
      const inQueue = batchItems.some(other => other.tempId !== item.tempId && (
        areCodesMatching(other.caixa, item.caixa) ||
        areCodesMatching(other.pedido, item.pedido) ||
        areCodesMatching(other.caixa, item.pedido) ||
        areCodesMatching(other.pedido, item.caixa)
      ));
      const base = caixasMap.get(item.caixa.trim().toUpperCase()) || caixasMap.get((item.pedido || '').trim().toUpperCase());
      const candidates = [item.caixa, item.pedido, base?.caixa, base?.pedido];
      const inSaved = lancamentos.some(l => candidates.some(code =>
        areCodesMatching(code, l.caixa) || areCodesMatching(code, l.pedido)));
      flags.set(item.tempId, Boolean(item.jaLancada || inQueue || inSaved));
    }
    return flags;
  }, [batchItems, lancamentos, caixasMap]);

  const displayedBatchItems = React.useMemo(() => {
    if (!batchFilterOnlyDuplicates) return batchItems;
    return batchItems.filter(item => {
      const p = (item.pedido || '').trim().toUpperCase();
      return p && (batchDuplicateOrdersSet.has(p) || duplicateFlags.get(item.tempId));
    });
  }, [batchItems, batchFilterOnlyDuplicates, batchDuplicateOrdersSet, duplicateFlags]);

  // Cálculos Operacionais WMS
  const colaboradoresAtivos = activeSeparadores.length; // Ex: 21 ativos
  const colaboradoresNecessarios = metaPorColaborador > 0
    ? (pedidosPendentes > 0 ? Math.round(pedidosPendentes / metaPorColaborador) : 0)
    : 0; // Ex: 740 / 80 = 9.25 -> 9 colaboradores (>= 9.50 arredonda para 10)

  return (
    <div className="space-y-3">
      {/* BARRA DE INDICADORES OPERACIONAIS COMPACTA (GRUPO PETRA) */}
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 gap-x-4 py-2 px-4 bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl text-xs text-[#D4C3B3] shadow-md">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          
  
  <div className="flex items-center gap-1.5">
  <span className="text-[#D4C3B3]">Pedidos:</span>
  <span className="font-mono font-bold text-[#F7EFE5]">
    {pedidosPendentes.toLocaleString('pt-BR')}
  </span>
</div>

<span className="text-[#D4C3B3]/30 select-none">|</span>

<div className="flex items-center gap-1.5">
  <span className="text-[#D4C3B3]">Ped/Colab:</span>
  <span className="font-mono font-bold text-[#F7EFE5]">
    {metaPorColaborador}
  </span>
</div>

<span className="text-[#D4C3B3]/30 select-none">|</span>

<div className="flex items-center gap-1.5">
  <span className="text-[#D4C3B3]">Colaboradores Necessários:</span>
  <span className="font-mono font-bold text-[#E08B2B]">
    {colaboradoresNecessarios}
  </span>
</div>
        </div>

        <button
          type="button"
          onClick={() => {
            setTempPendentes(pedidosPendentes);
            setTempMeta(metaPorColaborador);
            setIsEditingOperationalConfig(true);
          }}
          className="text-xs text-[#F7EFE5] hover:text-white px-2.5 py-1 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] border border-[rgba(230,215,195,0.15)] flex items-center gap-1.5 transition-colors cursor-pointer font-medium shadow-sm"
          title="Ajustar Parâmetros da Operação"
        >
          <SlidersHorizontal className="w-3 h-3 text-[#E08B2B]" />
          <span>Ajustar</span>
        </button>
      </div>

      {/* SECTION 1: ÁREA PRINCIPAL DA OPERAÇÃO - FOCO TOTAL NA LEITURA E BIPAGEM */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl shadow-xl overflow-hidden">
        {/* Mode Switcher Bar - Compacto e com alto contraste */}
        <div className="px-4 py-2.5 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#D4C3B3]">
              Modo de Bipagem:
            </span>
            <div className="inline-flex items-center p-0.5 bg-[rgba(215,198,180,0.3)] dark:bg-[#140C14] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.15)] rounded-[6px]">
              <button
                type="button"
                onClick={() => setScanMode('batch')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[4px] text-xs font-bold transition-colors cursor-pointer ${
                  scanMode === 'batch'
                    ? 'mode-btn-active shadow-xs'
                    : 'mode-btn-inactive'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Lote (Múltiplos Picklists)</span>
              </button>
              <button
                type="button"
                onClick={() => setScanMode('single')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[4px] text-xs font-bold transition-colors cursor-pointer ${
                  scanMode === 'single'
                    ? 'mode-btn-active shadow-xs'
                    : 'mode-btn-inactive'
                }`}
              >
                <Zap className="w-3 h-3" />
                <span>Individual (1 Caixa)</span>
              </button>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-3 text-xs text-[#D4C3B3]">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#2D8A66] animate-pulse" />
              <span className="text-[#2D8A66] font-semibold text-[11px]">Leitor Pronto</span>
            </span>
            <span className="text-[#D4C3B3]/40">•</span>
            <span className="text-[#D4C3B3] font-mono text-[11px]">Enter = Inserir</span>
          </div>
        </div>

        {/* ============================================================== */}
        {/* ALERTA DE DUPLICIDADE EM VERMELHO (DESTAQUE MÁXIMO PARA EXCEÇÃO) */}
        {duplicateBlockedError && (
          <div className="mx-4 mt-3 p-3.5 rounded-[6px] bg-[#9E3B4D]/20 border-2 border-[#9E3B4D] text-[#F7EFE5] shadow-xl animate-in fade-in duration-150">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-[#9E3B4D] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#9E3B4D] text-white">
                      Bip Duplicado Bloqueado
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#F7EFE5] bg-[#9E3B4D]/40 px-2 py-0.5 rounded border border-[#9E3B4D]/50">
                      Caixa: {duplicateBlockedError.caixa}
                    </span>
                    {duplicateBlockedError.pedido && (
                      <span className="text-xs font-mono font-semibold text-[#F7EFE5] bg-[#9E3B4D]/40 px-2 py-0.5 rounded border border-[#9E3B4D]/50">
                        Pedido: {duplicateBlockedError.pedido}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-[#F7EFE5] leading-snug">
                    {duplicateBlockedError.detalhes}
                  </p>
                  {duplicateBlockedError.separadorOriginal && (
                    <div className="text-xs text-[#D4C3B3] flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-medium">
                      <span>1º registro para: <strong className="text-[#E08B2B] font-bold">{duplicateBlockedError.separadorOriginal}</strong></span>
                      {duplicateBlockedError.dataOriginal && (
                        <span>Horário: <strong className="text-white">{duplicateBlockedError.dataOriginal}</strong></span>
                      )}
                      <span className="text-[#2D8A66]">Registro original mantido</span>
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDuplicateBlockedError(null);
                  setFlashDuplicateAlert(false);
                }}
                className="p-1 rounded bg-[#9E3B4D]/40 text-[#D4C3B3] hover:text-white hover:bg-[#9E3B4D] transition-colors shrink-0 cursor-pointer border border-[#9E3B4D]/50"
                title="Fechar alerta"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* MODE A: BATCH SCANNING (MÚLTIPLOS PICKLISTS POR VEZ) */}
        {/* ============================================================== */}
        {scanMode === 'batch' && (
          <div className="p-3.5 space-y-3">
            <div role="status" data-testid="scan-draft-status" className="text-xs p-3 rounded border border-current/20">
              {draftError || (!draftReady ? 'Preparando a proteção da fila…' :
                (draftRestored ? 'Fila recuperada neste dispositivo. ' : '') +
                'A fila é salva neste navegador, por conta. Só vira lançamento após a confirmação do servidor. Não limpe os dados do Chrome com caixas pendentes.')}
              {draftError && draftReady && <button type="button" className="underline ml-2" onClick={() => persistDraft()}>Tentar salvar novamente</button>}
            </div>
            <fieldset disabled={!draftReady || !!draftError} className="contents">
            {/* Top controls: Separator & Barcode Input */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
              {/* Separador Select */}
              <div className="lg:col-span-4">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#D4C3B3] mb-1 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#E08B2B]" />
                  <span>1. Separador Responsável *</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#D4C3B3]/40 absolute left-3 top-3" />
                  <select
                    required
                    value={batchSeparadorId}
                    onChange={e => changeBatchSeparador(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-sm font-semibold text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] transition-colors cursor-pointer"
                  >
                    <option value="" disabled hidden aria-label="Selecione o separador"></option>
                    {activeSeparadores.map(sep => (
                      <option key={sep.id} value={sep.id}>
                        {sep.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fast Barcode Continuous Scan Input - HERO PRINCIPAL DA TELA (NÍVEL 1) */}
              <div className="lg:col-span-8">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#F7EFE5] flex items-center gap-2">
                    <span className="flex items-center gap-1.5">
                      <Barcode className="w-4 h-4 text-[#E08B2B]" />
                      2. Bipar Picklist / Caixa *
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#D4C3B3] bg-[#2C1A2C] px-2 py-0.5 rounded-[6px] border border-[rgba(230,215,195,0.15)] font-medium tracking-normal">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2D8A66]" />
                      Pronto para leitura
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPasteArea(!showPasteArea)}
                    className="text-[11px] text-[#D4C3B3] hover:text-[#F7EFE5] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>{showPasteArea ? 'Ocultar Colar' : 'Colar Lista'}</span>
                  </button>
                </div>

                <form
                  onSubmit={e => {
                    e.preventDefault();
                    const val = (batchScanInputRef.current?.value || batchScanInput).trim();
                    if (batchScanInputRef.current) batchScanInputRef.current.value = '';
                    setBatchScanInput('');
                    if (val) {
                      handleAddBatchCode(val);
                    }
                  }}
                  className="relative"
                >
                  <Barcode className="w-5 h-5 text-[#E08B2B] absolute left-3 top-3" />
                  <input
                    ref={batchScanInputRef}
                    type="text"
                    autoFocus
                    maxLength={100}
                    placeholder="Bipe o código do picklist ou caixa aqui..."
                    value={batchScanInput}
                    onChange={e => {
                      setBatchScanInput(e.target.value.toUpperCase());
                      if (flashDuplicateAlert) setFlashDuplicateAlert(false);
                    }}
                    onKeyDown={handleBatchScanKeyDown}
                    className={`w-full pl-10 pr-36 py-2.5 bg-[#1A0E1A] border-2 rounded-[6px] text-base sm:text-lg font-mono font-bold placeholder-[#D4C3B3]/40 focus:outline-none transition-all uppercase ${
                      flashDuplicateAlert
                        ? 'border-[#9E3B4D] ring-2 ring-[#9E3B4D]/50 text-[#F7EFE5] bg-[#9E3B4D]/20'
                        : 'border-[#E08B2B] text-[#F7EFE5] shadow-[0_0_12px_rgba(224,139,43,0.22)] focus:border-[#E08B2B] focus:ring-2 focus:ring-[#E08B2B]/40'
                    }`}
                  />
                  <button
                    type="submit"
                    className="btn-adicionar absolute right-1.5 top-1.5 bottom-1.5 px-3.5 rounded-[6px] font-extrabold text-xs uppercase tracking-wide flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>+ ADICIONAR</span>
                  </button>
                </form>
                <p className="text-[11px] text-[#D4C3B3] mt-1 flex items-center justify-between font-medium">
                  <span>Leitura contínua ativa. Pressione Enter para adicionar à fila.</span>
                  <span className="text-[#D4C3B3]/70 hidden sm:inline">Cursor mantido no campo</span>
                </p>

                {/* ALERTA IMEDIATO DE DUPLICIDADE EM LINHA (LOGO ABAIXO DO CAMPO DE BIPAGEM) */}
                {duplicateBlockedError && (
                  <div className="mt-2 p-2.5 rounded-lg bg-red-950/90 border border-red-500 text-red-100 animate-in fade-in duration-150">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white">
                              Duplicado Bloqueado
                            </span>
                            <span className="font-mono text-xs font-semibold text-red-200">
                              Caixa: <strong className="text-white">{duplicateBlockedError.caixa}</strong>
                            </span>
                            {duplicateBlockedError.pedido && (
                              <span className="font-mono text-xs text-red-200">
                                • Pedido: <strong className="text-white">{duplicateBlockedError.pedido}</strong>
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-red-100">
                            {duplicateBlockedError.detalhes}
                          </p>
                          {duplicateBlockedError.separadorOriginal && (
                            <p className="text-[11px] text-amber-200">
                              1º registro: <strong>{duplicateBlockedError.separadorOriginal}</strong> ({duplicateBlockedError.dataOriginal})
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDuplicateBlockedError(null);
                          setFlashDuplicateAlert(false);
                          batchScanInputRef.current?.focus();
                        }}
                        className="text-red-400 hover:text-white p-0.5 rounded hover:bg-red-900/60 cursor-pointer"
                        title="Fechar alerta"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Optional Paste Area */}
            {showPasteArea && (
              <div className="p-3 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] space-y-2 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F7EFE5] flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5 text-[#E08B2B]" />
                    Cole códigos de caixas ou picklists (linha por linha):
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPasteArea(false)}
                    className="text-[#D4C3B3] hover:text-[#F7EFE5] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={batchPasteInput}
                  onChange={e => setBatchPasteInput(e.target.value.toUpperCase())}
                  placeholder="CX-1001&#10;CX-1002&#10;CX-1003"
                  className="w-full p-2 bg-[#140C14] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] placeholder-[#D4C3B3]/40 focus:outline-none focus:border-[#E08B2B]"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleProcessPastedCodes}
                    disabled={!batchPasteInput.trim()}
                    className="px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                  >
                    <ListPlus className="w-3.5 h-3.5 text-[#E08B2B]" />
                    <span>Processar Lista</span>
                  </button>
                </div>
              </div>
            )}

            {/* Scanned flash feedback */}
            {lastScannedFeedback && (
              <div className="p-2 rounded-[6px] border border-[rgba(230,215,195,0.15)] bg-[#1A0E1A] text-xs flex items-center justify-between text-[#D4C3B3] animate-in fade-in">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#2D8A66] shrink-0" />
                  <span>
                    Bipado: <strong className="font-mono text-[#F7EFE5]">{lastScannedFeedback.caixa}</strong> ({lastScannedFeedback.itens} itens) —{' '}
                    {lastScannedFeedback.found ? 'Localizado na Base' : 'Adicionado como avulso'}
                  </span>
                </div>
                <span className="text-[11px] text-[#D4C3B3]/70">Pronto para o próximo bip</span>
              </div>
            )}

            {/* BATCH QUEUE TABLE (NÍVEL 2 DA HIERARQUIA) */}
            <div className="space-y-2">
              <div className="rounded-[6px] border border-[rgba(230,215,195,0.15)] bg-[#1A0E1A] overflow-hidden">
                <div className="px-3 py-2 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-[#D4C3B3]">
                    <span className="font-semibold text-[#F7EFE5] uppercase tracking-wider">
                      Fila de Picklists:
                    </span>
                    <span className="font-mono text-[#E08B2B] font-bold">
                      {batchItems.length} {batchItems.length === 1 ? 'caixa' : 'caixas'} ({batchTotalItems} itens)
                    </span>
                    {batchDuplicateOrdersCount > 0 && (
                      <>
                        <span className="text-[#D4C3B3]/30 select-none">|</span>
                        <span className="text-[#9E3B4D] font-semibold flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          {batchDuplicateOrdersCount} {batchDuplicateOrdersCount === 1 ? 'duplicado' : 'duplicados'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBatchFilterOnlyDuplicates(prev => !prev)}
                          className={`text-[11px] px-2 py-0.5 rounded-[4px] border transition-colors cursor-pointer ${
                            batchFilterOnlyDuplicates
                              ? 'bg-[#9E3B4D] text-white border-[#9E3B4D] font-bold'
                              : 'bg-[#9E3B4D]/20 text-[#9E3B4D] hover:bg-[#9E3B4D]/30 border-[#9E3B4D]/40'
                          }`}
                        >
                          {batchFilterOnlyDuplicates ? 'Exibindo Duplicados' : 'Filtrar Duplicados'}
                        </button>
                      </>
                    )}
                  </div>

                  {(batchItems.length > 0 || pendingScans.length > 0) && (
                    <button
                      type="button"
                      onClick={handleClearBatch}
                      className="text-xs text-[#D4C3B3] hover:text-[#9E3B4D] flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar Fila</span>
                    </button>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto">
                  <div aria-live="polite">
                    {pendingScans.map(scan => (
                      <div key={scan.id} className="px-3 py-2 border-b border-current/10 flex items-center gap-3 text-sm">
                        <span className="font-mono font-semibold">{scan.code}</span>
                        <span className={scan.error ? 'text-red-600' : 'text-amber-600'}>
                          {scan.error ? 'Consulta falhou — não confirmado' : 'Consultando dados…'}
                        </span>
                        {scan.error && <button type="button" className="underline" onClick={() => {
                          if (!draftReadyRef.current || !persistDraft()) return;
                          pendingScansRef.current.delete(scan.code);
                          publishPendingScans();
                          void handleAddBatchCode(scan.code);
                        }}>Tentar novamente</button>}
                        <button type="button" className="ml-auto underline" onClick={() => {
                          pendingScansRef.current.delete(scan.code);
                          publishPendingScans();
                        }}>Remover</button>
                      </div>
                    ))}
                  </div>

                  {batchItems.length === 0 && pendingScans.length === 0 ? (
                    <div className="py-6 text-center text-[#D4C3B3] text-xs">
                      <Barcode className="w-6 h-6 mx-auto text-[#D4C3B3]/50 mb-1" />
                      <p className="font-medium text-[#F7EFE5]">Nenhum picklist na fila</p>
                      <p className="text-[#D4C3B3] text-[11px] mt-0.5">
                        Bipe as caixas em sequência com o leitor para montar o lote.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] text-[#D4C3B3] font-semibold text-[11px] uppercase">
                        <tr>
                          <th className="py-1.5 px-3">#</th>
                          <th className="py-1.5 px-3">Caixa</th>
                          <th className="py-1.5 px-3">Pedido</th>
                          <th className="py-1.5 px-3 text-center">Itens</th>
                          <th className="py-1.5 px-3">Rota</th>
                          <th className="py-1.5 px-3 text-center">Status</th>
                          <th className="py-1.5 px-3 text-right">Remover</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[rgba(230,215,195,0.08)]">
                        {displayedBatchItems.map((item, idx) => {
                          const isDuplicado = duplicateFlags.get(item.tempId) || false;

                          return (
                            <tr
                              key={item.tempId}
                              className={
                                isDuplicado
                                  ? "bg-[#9E3B4D]/25 border-l-4 border-l-[#9E3B4D] hover:bg-[#9E3B4D]/35 transition-colors"
                                  : "hover:bg-[#2C1A2C] transition-colors"
                              }
                            >
                              <td className={`py-1.5 px-3 font-mono text-[11px] ${isDuplicado ? 'text-[#9E3B4D] font-bold' : 'text-[#D4C3B3]'}`}>
                                {batchItems.length - idx}
                              </td>
                              <td className={`py-1.5 px-3 font-mono font-semibold ${isDuplicado ? 'text-[#9E3B4D] font-bold' : 'text-[#E08B2B]'}`}>
                                {item.caixa}
                              </td>
                              <td className={`py-1.5 px-3 font-mono ${isDuplicado ? 'text-[#9E3B4D] font-bold' : 'text-[#F7EFE5]'}`}>
                                {item.pedido}
                              </td>
                              <td className={`py-1.5 px-3 text-center font-mono font-semibold ${isDuplicado ? 'text-[#9E3B4D] font-bold' : 'text-[#2D8A66]'}`}>
                                {item.itens}
                              </td>
                              <td className="py-1.5 px-3 text-[#D4C3B3] truncate max-w-xs">
                                {item.rota ? (
                                  <span className={`px-1.5 py-0.5 rounded font-mono text-[11px] ${isDuplicado ? 'bg-[#9E3B4D]/40 text-[#F7EFE5] border border-[#9E3B4D]/50' : 'bg-[#2C1A2C] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)]'}`}>
                                    {item.rota}
                                  </span>
                                ) : (
                                  <span className="text-[#D4C3B3]/40">-</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-center">
                                {isDuplicado ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#9E3B4D] text-white inline-flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" />
                                    DUPLICADO
                                  </span>
                                ) : item.origem === 'base' ? (
                                  <span className="text-[11px] text-[#D4C3B3]">
                                    Na Base
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[#D4C3B3]/70">
                                    Avulso
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBatchItem(item.tempId)}
                                  className={`p-1 rounded transition-colors cursor-pointer ${
                                    isDuplicado
                                      ? 'text-[#9E3B4D] hover:text-white hover:bg-[#9E3B4D]'
                                      : 'text-[#D4C3B3] hover:text-[#9E3B4D] hover:bg-[#2C1A2C]'
                                  }`}
                                  title="Remover da fila"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Batch Action Confirmation Bar */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2.5 border-t border-[rgba(230,215,195,0.15)]">
                <div className="flex-1 w-full sm:w-auto">
                  <input
                    type="text"
                    maxLength={2000}
                    placeholder="Observação opcional para todo o lote..."
                    value={batchObs}
                    onChange={e => changeBatchObs(e.target.value)}
                    className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] placeholder-[#D4C3B3]/40 focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2">
                  {batchItems.length > 0 && !batchSeparadorId && (
                    <span className="text-[11px] text-[#E08B2B] font-medium flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#E08B2B]" />
                      Selecione o separador
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleConfirmBatchLaunch}
                    disabled={!draftReady || !!draftError || saving || (!retryBatchRef.current && pendingScans.length > 0) || batchItems.length === 0}
                    className="btn-confirmar-lote w-full sm:w-auto px-5 py-2 rounded-[6px] font-extrabold text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer shadow-md"
                  >
                    {saving ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Confirmando...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Confirmar Lote ({batchItems.length})</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
            </fieldset>
          </div>
        )}

        {/* ============================================================== */}
        {/* MODE B: SINGLE BOX SCAN FORM */}
        {/* ============================================================== */}
        {scanMode === 'single' && (
          <form onSubmit={handleSingleSubmit} className="p-3.5 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
              {/* Caixa Barcode Input - HERO PRINCIPAL */}
              <div className="md:col-span-6">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[#F7EFE5] flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-[#E08B2B]" />
                    <span>1. Código da Caixa *</span>
                  </label>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#D4C3B3] bg-[#2C1A2C] px-2 py-0.5 rounded-[6px] border border-[rgba(230,215,195,0.15)] font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2D8A66]" />
                    Pronto
                  </span>
                </div>
                <div className="relative">
                  <Barcode className="w-5 h-5 text-[#E08B2B] absolute left-3 top-3" />
                  <input
                    ref={singleCaixaInputRef}
                    type="text"
                    required
                    autoFocus
                    placeholder="Bipe ou digite o código da caixa..."
                    value={caixaInput}
                    onChange={e => {
                      setCaixaInput(e.target.value.toUpperCase());
                      if (flashDuplicateAlert) setFlashDuplicateAlert(false);
                    }}
                    className={`w-full pl-10 pr-10 py-2.5 bg-[#1A0E1A] border-2 rounded-[6px] text-base sm:text-lg font-mono font-bold placeholder-[#D4C3B3]/40 focus:outline-none transition-all uppercase ${
                      flashDuplicateAlert
                        ? 'border-[#9E3B4D] ring-2 ring-[#9E3B4D]/50 text-[#F7EFE5] bg-[#9E3B4D]/20'
                        : 'border-[#E08B2B] text-[#F7EFE5] shadow-[0_0_12px_rgba(224,139,43,0.22)] focus:border-[#E08B2B] focus:ring-2 focus:ring-[#E08B2B]/40'
                    }`}
                  />
                  {lookupLoading && (
                    <RefreshCw className="w-4 h-4 text-[#E08B2B] animate-spin absolute right-3 top-3" />
                  )}
                </div>

                {/* ALERTA IMEDIATO DE DUPLICIDADE EM MODO INDIVIDUAL */}
                {duplicateBlockedError && (
                  <div className="mt-2 p-2.5 rounded-[6px] bg-[#9E3B4D]/20 border border-[#9E3B4D] text-[#F7EFE5] animate-in fade-in duration-150">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-[#9E3B4D] shrink-0 mt-0.5" />
                        <div className="space-y-0.5 text-xs">
                          <p className="font-bold text-[#F7EFE5] uppercase tracking-wide">
                            Bip Duplicado Bloqueado
                          </p>
                          <p className="font-medium text-[#D4C3B3]">
                            {duplicateBlockedError.detalhes}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDuplicateBlockedError(null);
                          setFlashDuplicateAlert(false);
                          singleCaixaInputRef.current?.focus();
                        }}
                        className="text-[#D4C3B3] hover:text-white p-0.5 rounded hover:bg-[#9E3B4D]/40 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Separador Select */}
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#D4C3B3] mb-1 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#E08B2B]" />
                  <span>2. Separador Responsável *</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#D4C3B3]/40 absolute left-3 top-3" />
                  <select
                    required
                    value={selectedSeparadorId}
                    onChange={e => setSelectedSeparadorId(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-sm font-semibold text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] transition-colors cursor-pointer"
                  >
                    <option value="">-- Selecione ({activeSeparadores.length} Ativos) --</option>
                    {activeSeparadores.map(sep => (
                      <option key={sep.id} value={sep.id}>
                        {sep.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Submit Button */}
              <div className="md:col-span-2 pt-0 md:pt-6">
                <button
                  type="submit"
                  disabled={saving || !caixaInput.trim()}
                  className="w-full py-2.5 px-3 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] font-extrabold text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-md"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>{saving ? '...' : 'Salvar'}</span>
                </button>
              </div>
            </div>

            {/* Secondary Details Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2 border-t border-[rgba(230,215,195,0.15)]">
              <div>
                <label className="block text-[11px] font-semibold text-[#D4C3B3] mb-1">
                  Número do Pedido
                </label>
                <input
                  type="text"
                  placeholder="ex: PED-500120"
                  value={pedidoInput}
                  onChange={e => setPedidoInput(e.target.value)}
                  className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] placeholder-[#D4C3B3]/40 focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#D4C3B3] mb-1">
                  Quantidade de Itens
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="1"
                  value={itensInput}
                  onChange={e => setItensInput(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                  className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] placeholder-[#D4C3B3]/40 focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[#D4C3B3] mb-1">
                  Observações do Supervisor (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="ex: Conferência avulsa, recontagem, etc."
                  value={observacoesInput}
                  onChange={e => setObservacoesInput(e.target.value)}
                  className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] placeholder-[#D4C3B3]/40 focus:outline-none focus:border-[#E08B2B]"
                />
              </div>
            </div>

            {/* Feedback & Warning messages */}
            {lookupFeedback && (
              <div
                className={`p-3 rounded-[6px] text-xs flex items-center justify-between gap-2 border ${
                  foundCaixa
                    ? 'bg-[#2D8A66]/20 border-[#2D8A66]/40 text-[#2D8A66]'
                    : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.2)] text-[#F7EFE5]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {foundCaixa ? (
                    <CheckCircle2 className="w-4 h-4 text-[#2D8A66] shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-[#D4C3B3] shrink-0" />
                  )}
                  <span>{lookupFeedback}</span>
                </div>
                {foundCaixa && (
                  <span className="text-[10px] text-[#2D8A66] font-mono">
                    Captação: {formatDateTimeSP(foundCaixa.data_captacao)}
                  </span>
                )}
              </div>
            )}

            {isDuplicateWarning && (
              <div className="p-3 rounded-[6px] bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#F7EFE5] text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#9E3B4D] mt-0.5 shrink-0" />
                <div>
                  <span className="font-bold text-[#9E3B4D]">Aviso de Duplicidade:</span> Esta caixa já possui{' '}
                  <span className="font-bold underline">{duplicateHistory.length} lançamento(s)</span> registrado(s):
                  <ul className="mt-1 space-y-0.5 list-disc list-inside text-[#D4C3B3] text-[11px]">
                    {duplicateHistory.slice(0, 3).map(h => (
                      <li key={h.id}>
                        {formatDateTimeSP(h.data)} por <span className="font-semibold text-[#F7EFE5]">{h.autor}</span> para{' '}
                        <span className="font-semibold text-[#E08B2B]">{h.separador_nome}</span> ({h.itens} itens)
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Recent Saved in Current Session (Single Mode) */}
            {recentSaved.length > 0 && (
              <div className="pt-3 border-t border-[rgba(230,215,195,0.15)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#F7EFE5] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2D8A66]" />
                    <span>Últimas Bipagens Salvas:</span>
                  </span>
                  <span className="text-[11px] font-mono text-[#D4C3B3]">
                    {recentSaved.length} registros neste turno
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                  {recentSaved.slice(0, 4).map(item => (
                    <div
                      key={item.id}
                      className="p-2 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-[#2D8A66] shrink-0" />
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-[#E08B2B] block truncate">{item.caixa}</span>
                          <span className="text-[10px] text-[#D4C3B3] block truncate">{item.separador}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <span className="font-bold text-[#F7EFE5] block">{item.itens} it</span>
                        <span className="text-[10px] text-[#D4C3B3] font-mono block">{item.time}</span>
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
          <div className="mx-5 mb-4 p-3 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 text-[#2D8A66] text-xs font-semibold flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#2D8A66] shrink-0" />
              <span>{saveSuccess}</span>
            </div>
            <button onClick={() => setSaveSuccess(null)} className="text-[#2D8A66] hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {saveError && (
          <div className="mx-5 mb-4 p-3 rounded-[6px] bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] text-xs font-semibold flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#9E3B4D] shrink-0" />
              <span>{saveError}</span>
            </div>
            <button onClick={() => setSaveError(null)} className="text-[#9E3B4D] hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* SECTION 3: REAL-TIME FEED & DATA TABLE */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl shadow-xl overflow-hidden text-[#F7EFE5]">
        {/* Table Controls Header */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#D4C3B3] mr-1 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#E08B2B]" />
              Período:
            </span>

            <button
              onClick={() => setPeriodo('hoje')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'hoje'
                  ? 'bg-[#E2D4C3] dark:bg-[#E08B2B] text-[#23121E] dark:text-[#140C14] font-extrabold shadow-xs border border-[rgba(90,45,60,0.2)] dark:border-[#E08B2B]/30'
                  : 'bg-[rgba(215,198,180,0.2)] dark:bg-[#2C1A2C] text-[#23121E]/80 dark:text-[#F7EFE5] hover:bg-[rgba(215,198,180,0.4)] dark:hover:bg-[#382238] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)]'
              }`}
            >
              Hoje
            </button>

            <button
              onClick={() => setPeriodo('ontem')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'ontem'
                  ? 'bg-[#E2D4C3] dark:bg-[#E08B2B] text-[#23121E] dark:text-[#140C14] font-extrabold shadow-xs border border-[rgba(90,45,60,0.2)] dark:border-[#E08B2B]/30'
                  : 'bg-[rgba(215,198,180,0.2)] dark:bg-[#2C1A2C] text-[#23121E]/80 dark:text-[#F7EFE5] hover:bg-[rgba(215,198,180,0.4)] dark:hover:bg-[#382238] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)]'
              }`}
            >
              Ontem
            </button>

            <button
              onClick={() => setPeriodo('esta_semana')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'esta_semana'
                  ? 'bg-[#E2D4C3] dark:bg-[#E08B2B] text-[#23121E] dark:text-[#140C14] font-extrabold shadow-xs border border-[rgba(90,45,60,0.2)] dark:border-[#E08B2B]/30'
                  : 'bg-[rgba(215,198,180,0.2)] dark:bg-[#2C1A2C] text-[#23121E]/80 dark:text-[#F7EFE5] hover:bg-[rgba(215,198,180,0.4)] dark:hover:bg-[#382238] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)]'
              }`}
            >
              Esta Semana
            </button>

            <button
              onClick={() => setPeriodo('este_mes')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'este_mes'
                  ? 'bg-[#E2D4C3] dark:bg-[#E08B2B] text-[#23121E] dark:text-[#140C14] font-extrabold shadow-xs border border-[rgba(90,45,60,0.2)] dark:border-[#E08B2B]/30'
                  : 'bg-[rgba(215,198,180,0.2)] dark:bg-[#2C1A2C] text-[#23121E]/80 dark:text-[#F7EFE5] hover:bg-[rgba(215,198,180,0.4)] dark:hover:bg-[#382238] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)]'
              }`}
            >
              Este Mês
            </button>

            <button
              onClick={() => setPeriodo('personalizado')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer ${
                periodo === 'personalizado'
                  ? 'bg-[#E2D4C3] dark:bg-[#E08B2B] text-[#23121E] dark:text-[#140C14] font-extrabold shadow-xs border border-[rgba(90,45,60,0.2)] dark:border-[#E08B2B]/30'
                  : 'bg-[rgba(215,198,180,0.2)] dark:bg-[#2C1A2C] text-[#23121E]/80 dark:text-[#F7EFE5] hover:bg-[rgba(215,198,180,0.4)] dark:hover:bg-[#382238] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)]'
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
                  className="px-2 py-1 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-[#F7EFE5]"
                />
                <span className="text-[#D4C3B3]">até</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={e => setCustomEnd(e.target.value)}
                  className="px-2 py-1 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-[#F7EFE5]"
                />
              </div>
            )}
          </div>

          {/* Export Buttons */}
          <div className="flex items-center gap-2">
            {onOpenFiscalTiming && (
              <button
                onClick={onOpenFiscalTiming}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#E08B2B]/20 hover:bg-[#E08B2B]/30 text-[#E08B2B] border border-[#E08B2B]/40 text-xs font-bold transition-colors cursor-pointer shadow-sm"
                title="Configurar timing de exportação dos dados com Código Fiscal (CFOP)"
              >
                <Clock className="w-3.5 h-3.5 text-[#E08B2B]" />
                <span>Timing Fiscal (CFOP)</span>
              </button>
            )}

            <button
              disabled={!historyReady}
              onClick={() => exportLancamentos(filteredLancamentos, 'xlsx')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2D8A66]/20 hover:bg-[#2D8A66]/30 text-[#2D8A66] border border-[#2D8A66]/40 text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar registros filtrados para planilha Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              disabled={!historyReady}
              onClick={() => exportLancamentos(filteredLancamentos, 'csv')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar registros em formato CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Search and Secondary Filter Bar */}
        <div className="p-3.5 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#D4C3B3]/50 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por caixa, pedido, separador..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] placeholder-[#D4C3B3]/40 focus:outline-none focus:border-[#E08B2B] transition-colors"
            />
          </div>

          {/* Filter by Supervisor Author */}
          <div>
            <select
              value={filterSupervisor}
              onChange={e => setFilterSupervisor(e.target.value)}
              className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] cursor-pointer"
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
              className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] cursor-pointer"
            >
              <option value="todos">Todos os Separadores</option>
              {separadores.map(s => (
                <option key={s.id} value={s.id}>
                  {s.nome} {!s.ativo ? '(Inativo)' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Filter by Duplicates */}
          <div>
            <button
              type="button"
              onClick={() => setFilterOnlyDuplicates(prev => !prev)}
              className={`w-full py-1.5 px-3 rounded-[6px] text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                filterOnlyDuplicates
                  ? 'bg-[#9E3B4D] text-white border-[#9E3B4D] shadow-sm shadow-[#9E3B4D]/30'
                  : duplicateOrdersCount > 0
                    ? 'bg-[#9E3B4D]/15 hover:bg-[#9E3B4D]/25 text-[#9E3B4D] border-[#9E3B4D]/30'
                    : 'bg-[#1A0E1A] hover:bg-[#2C1A2C] text-[#D4C3B3] border-[rgba(230,215,195,0.15)]'
              }`}
              title="Filtrar lançamentos para exibir apenas pedidos duplicados"
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${filterOnlyDuplicates ? 'text-white' : duplicateOrdersCount > 0 ? 'text-[#9E3B4D] animate-pulse' : 'text-[#D4C3B3]/40'}`} />
              <span>{filterOnlyDuplicates ? 'Exibindo Duplicados' : `Filtrar Duplicados (${duplicateOrdersCount})`}</span>
            </button>
          </div>
        </div>

        {/* Bulk Selection Action Floating/Pinned Banner */}
        {selectedIds.size > 0 && (
          <div className="px-4 py-3 bg-[#E08B2B]/15 border-b border-[#E08B2B]/30 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-[4px] bg-[#E08B2B] text-[#140C14] font-black text-xs">
                {selectedIds.size}
              </span>
              <span className="text-xs font-bold text-[#E08B2B]">
                {selectedIds.size === 1 ? '1 lançamento selecionado' : `${selectedIds.size} lançamentos selecionados`}
              </span>
              {selectedInFilterCount < selectedIds.size && (
                <span className="text-[11px] text-[#D4C3B3]/80">
                  ({selectedInFilterCount} visíveis nesta listagem)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenBulkEdit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] text-xs font-extrabold transition-all shadow-sm cursor-pointer"
                title="Editar separador ou observações dos lançamentos selecionados"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Editar em Massa ({selectedIds.size})</span>
              </button>

              <button
                type="button"
                onClick={() => setIsBulkDeleteModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#9E3B4D] hover:bg-[#882F40] text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                title="Excluir lançamentos selecionados"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir Selecionados ({selectedIds.size})</span>
              </button>

              <button
                type="button"
                onClick={handleClearSelection}
                className="px-2.5 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#D4C3B3] hover:text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                title="Desmarcar todos"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 shadow-sm">
              <tr className="border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] text-[#D4C3B3] font-semibold uppercase tracking-wider text-[11px] backdrop-blur-md">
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
                      className="w-4 h-4 rounded-[4px] border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#E08B2B] focus:ring-[#E08B2B] accent-[#E08B2B] cursor-pointer"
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
            <tbody className="divide-y divide-[rgba(230,215,195,0.08)]">
              {!historyReady ? (
                <tr><td colSpan={9} className="py-12 text-center text-[#D4C3B3]" role={historyError ? 'alert' : 'status'}>
                  {historyError || 'Consultando lançamentos do período…'}
                  {historyError && <button type="button" className="ml-3 underline" onClick={() => setHistoryRetry(n => n + 1)}>Tentar novamente</button>}
                </td></tr>
              ) : filteredLancamentos.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-[#D4C3B3]">
                    <Boxes className="w-8 h-8 mx-auto text-[#D4C3B3]/40 mb-2" />
                    <p className="font-semibold text-[#F7EFE5]">Nenhum lançamento encontrado</p>
                    <p className="text-xs text-[#D4C3B3] mt-0.5">
                      Bipe os picklists acima para registrar a primeira separação do período.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredLancamentos.map((item, idx) => {
                  const isSelected = selectedIds.has(item.id);
                  const isVeryRecent = idx === 0 && new Date().getTime() - new Date(item.data).getTime() < 30000;
                  const normPed = (item.pedido || '').trim().toUpperCase();
                  const isDuplicateOrder = Boolean(normPed && duplicateOrdersSet.has(normPed));

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isDuplicateOrder
                          ? 'bg-[#9E3B4D]/25 border-l-4 border-l-[#9E3B4D] hover:bg-[#9E3B4D]/35 text-[#F7EFE5]'
                          : isSelected
                            ? 'bg-[#E08B2B]/15 border-l-2 border-[#E08B2B] hover:bg-[#2C1A2C]'
                            : isVeryRecent
                              ? 'bg-[#E08B2B]/10 hover:bg-[#2C1A2C]'
                              : 'hover:bg-[#2C1A2C]'
                      }`}
                    >
                      <td className="py-3 px-3 w-10 text-center">
                        <div className="flex items-center justify-center">
                          <input
                            type="checkbox"
                            id={`select-lancamento-${item.id}`}
                            checked={isSelected}
                            onChange={() => handleToggleRow(item.id)}
                            className="w-4 h-4 rounded-[4px] border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#E08B2B] focus:ring-[#E08B2B] accent-[#E08B2B] cursor-pointer"
                            title="Selecionar este lançamento"
                          />
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <div className={`font-medium text-[#F7EFE5]`}>
                          {formatDateTimeSP(item.data)}
                        </div>
                        <div className="text-[10px] text-[#D4C3B3]">{formatRelativeSP(item.data)}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span className={`font-mono font-bold px-2 py-0.5 rounded-[4px] border ${
                          isDuplicateOrder
                            ? 'bg-[#9E3B4D]/40 text-[#F7EFE5] border-[#9E3B4D]/50'
                            : 'bg-[#1A0E1A] text-[#E08B2B] border-[rgba(230,215,195,0.15)]'
                        }`}>
                          {item.caixa}
                        </span>
                      </td>

                      <td className="py-3 px-4 font-mono">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={isDuplicateOrder ? 'font-bold text-[#F7EFE5]' : 'text-[#F7EFE5]'}>
                            {item.pedido}
                          </span>
                          {isDuplicateOrder && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black bg-[#9E3B4D] text-white border border-[#9E3B4D]/60 shadow-sm animate-pulse">
                              <AlertTriangle className="w-3 h-3 text-white shrink-0" />
                              DUPLICADO
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-center">
                        <span className="font-mono font-extrabold px-2 py-0.5 rounded-[4px] bg-[#2D8A66]/15 text-[#2D8A66] border border-[#2D8A66]/30">
                          {item.itens}
                        </span>
                      </td>

                      <td className="py-3 px-4 font-semibold text-[#F7EFE5]">
                        {item.separador_nome}
                      </td>

                      <td className="py-3 px-4">
                        {(() => {
                          const supObj = supervisores.find(s => s.name === item.autor || (item.autor_email && s.email === item.autor_email));
                          return (
                            <div className="flex items-center gap-1.5 text-[#D4C3B3]">
                              <div
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: supObj?.avatarColor || '#E08B2B' }}
                              />
                              <div>
                                <span className="text-xs text-[#F7EFE5] font-medium">{item.autor}</span>
                                {supObj?.cargo && (
                                  <span className="text-[10px] text-[#D4C3B3] block leading-tight">
                                    {supObj.cargo}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-3 px-4 text-[#D4C3B3] max-w-xs truncate">
                        {item.observacoes || '-'}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEdit(item)}
                          className="p-1.5 rounded text-[#D4C3B3] hover:text-[#E08B2B] hover:bg-[#2C1A2C] transition-colors mr-1 cursor-pointer"
                          title="Editar Lançamento"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setLancamentoToDelete(item)}
                          className="p-1.5 rounded text-[#D4C3B3] hover:text-[#9E3B4D] hover:bg-[#2C1A2C] transition-colors cursor-pointer"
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
        <div className="px-4 py-3 border-t border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between text-xs text-[#D4C3B3]">
          <span>
            Exibindo <strong className="text-[#F7EFE5]">{historyReady ? filteredLancamentos.length : '—'}</strong> lançamentos
            {selectedIds.size > 0 && (
              <span className="ml-2 text-[#E08B2B] font-bold">
                ({selectedIds.size} selecionados)
              </span>
            )}
          </span>
        </div>
      </div>

      {/* EDIT MODAL */}
      {editingLancamento && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.15)] mb-4">
              <h3 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-[#E08B2B]" />
                Editar Lançamento: {editingLancamento.caixa}
              </h3>
              <button
                onClick={() => setEditingLancamento(null)}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Separador
                </label>
                <select
                  value={editSepId}
                  onChange={e => setEditSepId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] cursor-pointer"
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
                  <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                    Código Caixa
                  </label>
                  <input
                    type="text"
                    value={editCaixa}
                    onChange={e => setEditCaixa(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] uppercase focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                    Pedido
                  </label>
                  <input
                    type="text"
                    value={editPedido}
                    onChange={e => setEditPedido(e.target.value)}
                    className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Quantidade de Itens
                </label>
                <input
                  type="number"
                  min="1"
                  value={editItens}
                  onChange={e => setEditItens(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  value={editObs}
                  onChange={e => setEditObs(e.target.value)}
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[rgba(230,215,195,0.15)]">
                <button
                  type="button"
                  onClick={() => setEditingLancamento(null)}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] text-xs font-extrabold transition-colors cursor-pointer shadow-md"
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
          <div className="bg-[#231523] border border-[#E08B2B]/40 rounded-xl w-full max-w-lg shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.15)] mb-4">
              <h3 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-[#E08B2B]" />
                Editar {selectedIds.size} Lançamento(s) em Lote
              </h3>
              <button
                onClick={() => setIsBulkEditModalOpen(false)}
                disabled={isBulkProcessing}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Selected summary */}
            <div className="p-3 bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[6px] mb-4 text-xs">
              <div className="text-[#D4C3B3] mb-1.5 font-semibold">
                Caixas / Picklists selecionados ({selectedIds.size}):
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {lancamentos
                  .filter(l => selectedIds.has(l.id))
                  .slice(0, 15)
                  .map(l => (
                    <span
                      key={l.id}
                      className="px-2 py-0.5 rounded-[4px] bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] font-mono text-[11px] text-[#E08B2B]"
                    >
                      {l.caixa}
                    </span>
                  ))}
                {selectedIds.size > 15 && (
                  <span className="px-2 py-0.5 rounded-[4px] bg-[#2C1A2C] text-[#D4C3B3] text-[11px]">
                    +{selectedIds.size - 15} mais
                  </span>
                )}
              </div>
            </div>

            <form onSubmit={handleConfirmBulkEdit} className="space-y-4">
              {/* Option 1: Alter Separador */}
              <div className="p-3 rounded-[6px] border border-[rgba(230,215,195,0.15)] bg-[#1A0E1A] space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="apply-bulk-sep"
                    checked={applyBulkSep}
                    onChange={e => setApplyBulkSep(e.target.checked)}
                    className="w-4 h-4 rounded-[4px] border-[rgba(230,215,195,0.3)] bg-[#231523] text-[#E08B2B] focus:ring-[#E08B2B] accent-[#E08B2B] cursor-pointer"
                  />
                  <label htmlFor="apply-bulk-sep" className="text-xs font-bold text-[#F7EFE5] cursor-pointer">
                    Alterar Separador Responsável
                  </label>
                </div>

                {applyBulkSep && (
                  <select
                    value={bulkEditSepId}
                    onChange={e => setBulkEditSepId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] cursor-pointer"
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
              <div className="p-3 rounded-[6px] border border-[rgba(230,215,195,0.15)] bg-[#1A0E1A] space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="apply-bulk-obs"
                    checked={applyBulkObs}
                    onChange={e => setApplyBulkObs(e.target.checked)}
                    className="w-4 h-4 rounded-[4px] border-[rgba(230,215,195,0.3)] bg-[#231523] text-[#E08B2B] focus:ring-[#E08B2B] accent-[#E08B2B] cursor-pointer"
                  />
                  <label htmlFor="apply-bulk-obs" className="text-xs font-bold text-[#F7EFE5] cursor-pointer">
                    Definir / Substituir Observações
                  </label>
                </div>

                {applyBulkObs && (
                  <input
                    type="text"
                    placeholder="Digite a observação para aplicar a todos os itens selecionados..."
                    value={bulkEditObs}
                    onChange={e => setBulkEditObs(e.target.value)}
                    className="w-full px-3 py-2 bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                  />
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[rgba(230,215,195,0.15)]">
                <button
                  type="button"
                  onClick={() => setIsBulkEditModalOpen(false)}
                  disabled={isBulkProcessing}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isBulkProcessing || (!applyBulkSep && !applyBulkObs)}
                  className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] text-xs font-extrabold disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-md shadow-[#E08B2B]/20"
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
          <div className="bg-[#231523] border border-[#9E3B4D]/40 rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-[#F7EFE5]">
                  Excluir {selectedIds.size} Lançamentos?
                </h3>
                <p className="text-xs text-[#D4C3B3] mt-1 leading-relaxed">
                  Tem certeza de que deseja excluir os <strong className="text-[#9E3B4D] font-bold">{selectedIds.size}</strong> lançamentos selecionados? Esta ação não pode ser desfeita e removerá os dados de produtividade e ranking.
                </p>
              </div>
            </div>

            {/* Preview of boxes */}
            <div className="p-3 bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[6px] mb-4 text-xs">
              <div className="text-[#D4C3B3] mb-1 font-semibold">
                Caixas a serem removidas:
              </div>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {lancamentos
                  .filter(l => selectedIds.has(l.id))
                  .slice(0, 20)
                  .map(l => (
                    <span
                      key={l.id}
                      className="px-2 py-0.5 rounded-[4px] bg-[#2C1A2C] border border-[#9E3B4D]/40 font-mono text-[10px] text-[#F7EFE5]"
                    >
                      {l.caixa}
                    </span>
                  ))}
                {selectedIds.size > 20 && (
                  <span className="px-2 py-0.5 rounded-[4px] bg-[#2C1A2C] text-[#D4C3B3] text-[10px]">
                    +{selectedIds.size - 20} mais
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[rgba(230,215,195,0.15)]">
              <button
                type="button"
                onClick={() => setIsBulkDeleteModalOpen(false)}
                disabled={isBulkProcessing}
                className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                disabled={isBulkProcessing}
                className="px-4 py-2 rounded-[6px] bg-[#9E3B4D] hover:bg-[#882F40] text-white text-xs font-bold shadow-md shadow-[#9E3B4D]/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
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
          <div className="bg-[#231523] border border-[#9E3B4D]/40 rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-[#F7EFE5]">
                  Excluir Lançamento?
                </h3>
                <p className="text-xs text-[#D4C3B3] mt-0.5">
                  Deseja remover o lançamento da caixa <strong className="text-[#E08B2B] font-mono">{lancamentoToDelete.caixa}</strong> ({lancamentoToDelete.itens} itens para {lancamentoToDelete.separador_nome})?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[rgba(230,215,195,0.15)]">
              <button
                type="button"
                onClick={() => setLancamentoToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-[6px] bg-[#9E3B4D] hover:bg-[#882F40] text-white text-xs font-bold shadow-md shadow-[#9E3B4D]/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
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

      {/* MODAL PARA AJUSTAR PARÂMETROS OPERACIONAIS */}
      {isEditingOperationalConfig && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150 text-[#F7EFE5]">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.15)]">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#E08B2B]" />
                <h3 className="text-sm font-bold text-[#F7EFE5] uppercase tracking-wider">
                  Ajustar Parâmetros da Operação
                </h3>
              </div>
              <button
                onClick={() => setIsEditingOperationalConfig(false)}
                className="text-[#D4C3B3] hover:text-[#F7EFE5] p-1 rounded hover:bg-[#2C1A2C] cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const p = Math.max(0, Number(tempPendentes) || 0);
                const m = Math.max(1, Number(tempMeta) || 150);
                setPedidosPendentes(p);
                setMetaPorColaborador(m);
                localStorage.setItem('wms_pedidos_pendentes', String(p));
                localStorage.setItem('wms_meta_colaborador', String(m));
                setIsEditingOperationalConfig(false);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#D4C3B3] mb-1 flex items-center justify-between">
                  <span>Pedidos Pendentes</span>
                  <button
                    type="button"
                    onClick={() => setTempPendentes(caixasBaseStats?.total || totalCaixasBase || 1250)}
                    className="text-[10px] text-[#E08B2B] hover:underline font-normal cursor-pointer"
                  >
                    Usar Base CD ({(caixasBaseStats?.total || totalCaixasBase || 12056).toLocaleString('pt-BR')})
                  </button>
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={tempPendentes}
                  onChange={(e) => setTempPendentes(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-sm font-mono font-bold text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] transition-colors"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[500, 740, 1000, 1250, 2000, 5000].map(val => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTempPendentes(val)}
                      className="px-2 py-0.5 rounded-[4px] text-[10px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] font-mono border border-[rgba(230,215,195,0.15)] cursor-pointer transition-colors"
                    >
                      {val.toLocaleString('pt-BR')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#D4C3B3] mb-1">
                  Ped. por Colaborador
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={tempMeta}
                  onChange={(e) => setTempMeta(Number(e.target.value))}
                  className="w-full px-3.5 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-base font-mono font-bold text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] transition-colors"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[24, 50, 80, 100, 120, 150, 200].map(val => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTempMeta(val)}
                      className="px-2 py-0.5 rounded-[4px] text-[10px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] font-mono border border-[rgba(230,215,195,0.15)] cursor-pointer transition-colors"
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              {/* Simulação em tempo real dos cálculos operacionais */}
              {(() => {
                const simCapacidade = colaboradoresAtivos * tempMeta;
                const simNecessarios = tempMeta > 0
                  ? (tempPendentes > 0 ? Math.round(tempPendentes / tempMeta) : 0)
                  : 0;
                const simSaldoPedidos = simCapacidade - tempPendentes;
                const simIsFolga = simSaldoPedidos >= 0;

                return (
                  <div className="p-3.5 rounded-xl bg-[#1D101D] border border-[rgba(230,215,195,0.15)] text-xs space-y-2.5">
                    <div className="text-[11px] font-bold text-[#D4C3B3] uppercase tracking-wider flex items-center justify-between">
                      <span>Cálculo WMS em Tempo Real</span>
                      <span className={simIsFolga ? 'text-[#2D8A66]' : 'text-[#9E3B4D]'}>
                        {simIsFolga ? 'Folga Operacional' : 'Déficit Operacional'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[#D4C3B3] pt-1">
                      <div className="p-2 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)]">
                        <span className="text-[10px] text-[#D4C3B3] block uppercase font-medium">Capacidade Atual</span>
                        <strong className="font-mono text-sm text-[#F7EFE5]">{simCapacidade.toLocaleString('pt-BR')}</strong> pedidos
                      </div>
                      <div className="p-2 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)]">
                        <span className="text-[10px] text-[#E08B2B] block uppercase font-medium">Necessários</span>
                        <strong className="font-mono text-sm text-[#E08B2B]">{simNecessarios}</strong> colaboradores
                      </div>
                    </div>

                    <div className="flex items-center justify-between font-bold pt-1.5 border-t border-[rgba(230,215,195,0.15)]">
                      <span className="text-[#D4C3B3]">Saldo de Capacidade:</span>
                      <span className={`font-mono text-sm ${simIsFolga ? 'text-[#2D8A66]' : 'text-[#9E3B4D]'}`}>
                        {simSaldoPedidos > 0 ? `+${simSaldoPedidos}` : simSaldoPedidos} pedidos
                      </span>
                    </div>

                    <p className="text-[10px] text-[#D4C3B3] pt-1 leading-normal italic">
                      "Com {tempPendentes} pedidos e {tempMeta} ped/colab: {tempPendentes}/{tempMeta} = {(tempPendentes/tempMeta).toFixed(2)} → {simNecessarios} colaboradores necessários."
                    </p>
                  </div>
                );
              })()}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[rgba(230,215,195,0.15)]">
                <button
                  type="button"
                  onClick={() => setIsEditingOperationalConfig(false)}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold cursor-pointer border border-[rgba(230,215,195,0.15)] transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] text-xs font-extrabold shadow-md cursor-pointer transition-colors"
                >
                  Aplicar Parâmetros
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
export default LancamentosView;
