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
    const saved = localStorage.getItem('wms_pedidos_pendentes');
    return saved ? Number(saved) : 1250;
  });
  const [metaPorColaborador, setMetaPorColaborador] = useState<number>(() => {
    const saved = localStorage.getItem('wms_meta_colaborador');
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
  const lancamentosRef = useRef<Lancamento[]>([]);
  const isSubmittingSingleRef = useRef<boolean>(false);
  const scanLockRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  // Mantém os refs sempre sincronizados em tempo real com o estado
  useEffect(() => {
    batchItemsRef.current = batchItems;
  }, [batchItems]);

  useEffect(() => {
    lancamentosRef.current = lancamentos;
  }, [lancamentos]);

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

        if (result && result.caixa) {
          setFoundCaixa(result.caixa);
          setPedidoInput(result.caixa.pedido);
          setItensInput(result.caixa.itens);
          setDuplicateBlockedError(null);
          setIsDuplicateWarning(false);
          setDuplicateHistory([]);
          setLookupFeedback(
            `Localizado na Base: Pedido ${result.caixa.pedido} • ${result.caixa.itens} itens${result.caixa.rota ? ` • Rota: ${result.caixa.rota}` : ''}${result.caixa.cep_entrega ? ` • CEP: ${result.caixa.cep_entrega}` : ''}`
          );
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
    const jaLancada = lancamentosSet.has(clean);

    // 1. Procura na memória local da página ou no cache dinâmico
    let matched = findCaixaLocally(clean);

    // 2. Se não encontrar na página atual (devido à paginação), consulta a API / Firestore que possui toda a base (12.056+ caixas)
    if (!matched) {
      try {
        const lookupRes = await lookupCaixa(clean);
        if (lookupRes?.caixa) {
          matched = lookupRes.caixa;
          dynamicCaixasRef.current.set(clean, matched);
          dynamicCaixasRef.current.set(matched.caixa.toUpperCase(), matched);
          if (matched.pedido) dynamicCaixasRef.current.set(matched.pedido.toUpperCase(), matched);
        }
      } catch (err) {
        console.warn('Consulta remota da caixa na base geral:', err);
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
    if (!code) return;

    const clean = code.toUpperCase();

    const sepId = batchSeparadorId || selectedSeparadorId || activeSeparadores[0]?.id;
    if (!sepId) {
      playScannerBeep('error');
      setSaveError('Selecione o separador de pedidos responsável antes de bipar.');
      if (batchScanInputRef.current) batchScanInputRef.current.value = '';
      setBatchScanInput('');
      return;
    }

    // Resolve o código consultando localmente e via API/Firestore em toda a Base Geral
    const newItem = await resolveAndProcessCaixaCode(code);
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
      if (batchScanInputRef.current) batchScanInputRef.current.value = '';
      setBatchScanInput('');
      batchScanInputRef.current?.focus();
      return;
    }

    // 2. CHECAGEM DE DUPLICIDADE CONTRA LANÇAMENTOS JÁ SALVOS NO BANCO/FIREBASE
    const duplicateInDb = findDuplicateInDb(clean, targetPedido) || findDuplicateInDb(targetCaixa, targetPedido);
    // 3. CHECAGEM DE DUPLICIDADE CONTRA A FILA ATUAL (LOTE PENDENTE)
    const duplicateInBatch = findDuplicateInBatch(clean, targetPedido) || findDuplicateInBatch(targetCaixa, targetPedido);

    if (duplicateInDb || duplicateInBatch) {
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
      setBatchItems(batchItemsRef.current);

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
      if (batchScanInputRef.current) batchScanInputRef.current.value = '';
      setBatchScanInput('');
      batchScanInputRef.current?.focus();
      return;
    }

    // Registra o lock para o código atual
    scanLockRef.current = { code: clean, time: now };

    // Se é um código único e válido:
    playScannerBeep('success');

    // ATUALIZA O REF SÍNCRONO IMEDIATAMENTE antes do próximo bip
    batchItemsRef.current = [newItem, ...batchItemsRef.current];
    setBatchItems(batchItemsRef.current);

    setDuplicateBlockedError(null);
    setLastScannedFeedback({
      caixa: newItem.caixa,
      itens: newItem.itens,
      found: newItem.origem === 'base'
    });
    if (batchScanInputRef.current) batchScanInputRef.current.value = '';
    setBatchScanInput('');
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
    if (!batchPasteInput.trim()) return;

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

    const acceptedItems: BatchItem[] = [];
    const rejectedDuplicatesList: Array<{ caixa: string; pedido: string; motivo: string }> = [];

    for (const rawCode of codes) {
      const clean = rawCode.trim().toUpperCase();
      const newItem = await resolveAndProcessCaixaCode(rawCode);
      const targetCaixa = newItem.caixa;
      const targetPedido = newItem.pedido;

      const dupDb = findDuplicateInDb(targetCaixa, targetPedido) || findDuplicateInDb(clean, targetPedido);
      const dupBatch = findDuplicateInBatch(targetCaixa, targetPedido) || findDuplicateInBatch(clean, targetPedido) ||
        acceptedItems.some(it => areCodesMatching(it.caixa, targetCaixa) || areCodesMatching(it.pedido, targetPedido) || areCodesMatching(it.caixa, clean));

      if (dupDb || dupBatch) {
        newItem.jaLancada = true;
        rejectedDuplicatesList.push({
          caixa: targetCaixa,
          pedido: targetPedido,
          motivo: dupDb ? `Já lançado anteriormente` : `Repetido no lote`
        });
      }
      acceptedItems.push(newItem);
    }

    if (acceptedItems.length > 0) {
      batchItemsRef.current = [...acceptedItems, ...batchItemsRef.current];
      setBatchItems(batchItemsRef.current);
      playScannerBeep(rejectedDuplicatesList.length > 0 ? 'error' : 'success');
      setSaveSuccess(`${acceptedItems.length} picklist(s) processados. Itens duplicados aparecem destacados na fila.`);
      setTimeout(() => setSaveSuccess(null), 4000);
    }

    if (rejectedDuplicatesList.length > 0) {
      setDuplicateBlockedError({
        caixa: rejectedDuplicatesList[0].caixa,
        pedido: rejectedDuplicatesList[0].pedido,
        detalhes: `${rejectedDuplicatesList.length} duplicidade(s) detectadas e destacadas na fila (${rejectedDuplicatesList.map(d => d.pedido).slice(0, 4).join(', ')}...).`
      });
    }

    setBatchPasteInput('');
    setShowPasteArea(false);
    batchScanInputRef.current?.focus();
  };

  const handleRemoveBatchItem = (tempId: string) => {
    batchItemsRef.current = batchItemsRef.current.filter(item => item.tempId !== tempId);
    setBatchItems(batchItemsRef.current);
  };

  const handleClearBatch = () => {
    batchItemsRef.current = [];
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
      setSaveError('Por favor, selecione o Separador de Pedidos Responsável no campo "1. Separador" antes de confirmar o lote.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    setDuplicateBlockedError(null);

    try {
      const payload = batchItems.map(item => ({
        separador_id: sepId,
        caixa: item.caixa,
        pedido: item.pedido,
        itens: item.itens,
        observacoes: batchObs.trim() || undefined
      }));

      const res = await addLancamentoBatch(payload);

      // Sincroniza imediatamente o ref com os novos lançamentos confirmados
      if (res?.lancamentos && res.lancamentos.length > 0) {
        lancamentosRef.current = [...res.lancamentos, ...lancamentosRef.current];
      }

      playScannerBeep('success');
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
        `Lote de ${res.totalInserted || payload.length} caixas gravado com sucesso para ${sepName}.`
      );

      batchItemsRef.current = [];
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

  const baseFilteredLancamentos = React.useMemo(() => {
    return lancamentos.filter(l => {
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
  }, [lancamentos, startDate, endDate, filterSupervisor, filterSeparador, searchTerm]);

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

  const displayedBatchItems = React.useMemo(() => {
    if (!batchFilterOnlyDuplicates) return batchItems;
    return batchItems.filter(item => {
      const p = (item.pedido || '').trim().toUpperCase();
      return p && (batchDuplicateOrdersSet.has(p) || item.jaLancada || findDuplicateInDb(item.caixa, item.pedido));
    });
  }, [batchItems, batchFilterOnlyDuplicates, batchDuplicateOrdersSet, findDuplicateInDb]);

  // Cálculos Operacionais WMS
  const colaboradoresAtivos = activeSeparadores.length; // Ex: 21 ativos
  const capacidadeAtual = colaboradoresAtivos * metaPorColaborador; // Ex: 21 * 80 = 1680
  const colaboradoresNecessarios = metaPorColaborador > 0
    ? (pedidosPendentes > 0 ? Math.max(1, Math.round(pedidosPendentes / metaPorColaborador)) : 0)
    : 0; // Ex: 740 / 80 = 9.25 -> 9 colaboradores (>= 9.50 arredonda para 10)
  const saldoPedidos = capacidadeAtual - pedidosPendentes;
  const isFolga = saldoPedidos >= 0;

  return (
    <div className="space-y-3">
      {/* BARRA DE INDICADORES OPERACIONAIS SIMPLIFICADA */}
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 gap-x-4 py-2 px-3 bg-[#141416] border border-zinc-800/80 rounded-lg text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div
            onClick={() => {
              setTempPendentes(pedidosPendentes);
              setTempMeta(metaPorColaborador);
              setIsEditingOperationalConfig(true);
            }}
            className="flex items-center gap-1 cursor-pointer hover:text-zinc-200 transition-colors"
            title="Clique para alterar Pedidos Pendentes"
          >
            <span className="text-zinc-500">Pedidos:</span>
            <span className="font-mono font-bold text-zinc-200">{pedidosPendentes.toLocaleString('pt-BR')}</span>
          </div>
          <span className="text-zinc-700 select-none">|</span>
          <div className="flex items-center gap-1" title={`${colaboradoresAtivos} colaboradores ativos no turno`}>
            <span className="text-zinc-500">Ativos:</span>
            <span className="font-mono font-bold text-zinc-200">{colaboradoresAtivos}</span>
          </div>
          <span className="text-zinc-700 select-none">|</span>
          <div
            onClick={() => {
              setTempPendentes(pedidosPendentes);
              setTempMeta(metaPorColaborador);
              setIsEditingOperationalConfig(true);
            }}
            className="flex items-center gap-1 cursor-pointer hover:text-zinc-200 transition-colors"
            title="Clique para alterar Meta de Pedidos por Colaborador"
          >
            <span className="text-zinc-500">Ped/Colab:</span>
            <span className="font-mono font-bold text-zinc-200">{metaPorColaborador}</span>
          </div>
          <span className="text-zinc-700 select-none">|</span>
          <div
            onClick={() => {
              setTempPendentes(pedidosPendentes);
              setTempMeta(metaPorColaborador);
              setIsEditingOperationalConfig(true);
            }}
            className="flex items-center gap-1 cursor-pointer hover:text-zinc-200 transition-colors"
            title={`Colaboradores Necessários: ${colaboradoresNecessarios} (${pedidosPendentes} pedidos / ${metaPorColaborador} ped/colab)`}
          >
            <span className="text-zinc-500">Necessários:</span>
            <span className="font-mono font-bold text-amber-400">{colaboradoresNecessarios}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="text-zinc-500 hover:text-zinc-300 cursor-help transition-colors"
            title={`Cálculo WMS: Com ${pedidosPendentes.toLocaleString('pt-BR')} pedidos e meta de ${metaPorColaborador} ped/colab, são necessários ${colaboradoresNecessarios} colaboradores. Atualmente há ${colaboradoresAtivos} ativos, gerando capacidade de ${capacidadeAtual.toLocaleString('pt-BR')} pedidos e saldo de ${saldoPedidos > 0 ? `+${saldoPedidos}` : saldoPedidos} pedidos (${isFolga ? 'Folga' : 'Déficit'}).`}
          >
            <Info className="w-3.5 h-3.5" />
          </div>

          <button
            type="button"
            onClick={() => setShowTechnicalPanel(!showTechnicalPanel)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer border ${
              showTechnicalPanel
                ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                : 'bg-transparent border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
            }`}
            title="Exibir ou ocultar métricas secundárias e estatísticas detalhadas"
          >
            <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
            <span>{showTechnicalPanel ? 'Ocultar' : 'Indicadores'}</span>
            <ChevronDown className={`w-2.5 h-2.5 transition-transform duration-200 ${showTechnicalPanel ? 'rotate-180' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setTempPendentes(pedidosPendentes);
              setTempMeta(metaPorColaborador);
              setIsEditingOperationalConfig(true);
            }}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 px-2 py-0.5 rounded bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/60 flex items-center gap-1 transition-colors cursor-pointer"
            title="Ajustar Parâmetros da Operação"
          >
            <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
            <span>Ajustar</span>
          </button>
        </div>
      </div>

      {/* PAINEL RECOLHIDO DE INDICADORES TÉCNICOS (MÉTRICAS SECUNDÁRIAS) */}
      {showTechnicalPanel && (
        <div className="p-3 bg-[#121214] border border-zinc-800 rounded-lg space-y-2 animate-in fade-in duration-150">
          <div className="flex items-center justify-between text-xs text-zinc-400 pb-1.5 border-b border-zinc-800">
            <span className="font-semibold text-zinc-300 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
              Métricas Detalhadas do Período ({periodoLabel})
            </span>
            <button
              type="button"
              onClick={() => setShowTechnicalPanel(false)}
              className="text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            <div className="p-2.5 rounded bg-[#18181b] border border-zinc-800/80">
              <div className="text-zinc-400 text-[11px] font-medium">Total de Caixas</div>
              <div className="mt-0.5 text-lg font-bold font-mono text-zinc-100">{totalCaixas}</div>
              <p className="text-[10px] text-zinc-500">{periodoLabel}</p>
            </div>

            <div className="p-2.5 rounded bg-[#18181b] border border-zinc-800/80">
              <div className="text-zinc-400 text-[11px] font-medium">Total de Itens</div>
              <div className="mt-0.5 text-lg font-bold font-mono text-zinc-100">{totalItens}</div>
              <p className="text-[10px] text-zinc-500">{periodoLabel}</p>
            </div>

            <div className="p-2.5 rounded bg-[#18181b] border border-zinc-800/80">
              <div className="text-zinc-400 text-[11px] font-medium">Pedidos Únicos</div>
              <div className="mt-0.5 text-lg font-bold font-mono text-zinc-100">{totalPedidos}</div>
              <p className="text-[10px] text-zinc-500">{periodoLabel}</p>
            </div>

            <div className="p-2.5 rounded bg-[#18181b] border border-zinc-800/80">
              <div className="text-zinc-400 text-[11px] font-medium">Média Itens / Caixa</div>
              <div className="mt-0.5 text-lg font-bold font-mono text-zinc-100">{mediaItensPorCaixa}</div>
              <p className="text-[10px] text-zinc-500">Média ponderada</p>
            </div>

            <div
              onClick={() => setFilterOnlyDuplicates(prev => !prev)}
              className={`p-2.5 rounded border transition-colors cursor-pointer select-none ${
                duplicateOrdersCount > 0
                  ? filterOnlyDuplicates
                    ? 'bg-red-950/40 border-red-500 text-red-300'
                    : 'bg-[#18181b] border-red-500/30 text-red-300 hover:border-red-500/60'
                  : 'bg-[#18181b] border-zinc-800/80 text-zinc-400'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span>Pedidos Duplicados</span>
                {duplicateOrdersCount > 0 && <AlertTriangle className="w-3.5 h-3.5 text-red-400" />}
              </div>
              <div className="mt-0.5 text-lg font-bold font-mono">
                <span className={duplicateOrdersCount > 0 ? 'text-red-400' : 'text-zinc-100'}>
                  {duplicateOrdersCount}
                </span>
              </div>
              <p className="text-[10px] text-zinc-500">
                {duplicateOrdersCount > 0 ? (filterOnlyDuplicates ? 'Exibindo duplicados' : 'Clique para filtrar') : 'Nenhuma duplicidade'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1: ÁREA PRINCIPAL DA OPERAÇÃO - FOCO TOTAL NA LEITURA E BIPAGEM */}
      <div className="bg-[#18181b] border border-zinc-800 rounded-xl shadow-xl overflow-hidden">
        {/* Mode Switcher Bar - Compacto e sem poluição visual (Requisito 5) */}
        <div className="px-4 py-2 border-b border-zinc-800 bg-[#141416] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Modo de Bipagem:
            </span>
            <div className="inline-flex items-center p-0.5 bg-[#0f0f11] border border-zinc-800 rounded-lg">
              <button
                type="button"
                onClick={() => setScanMode('batch')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  scanMode === 'batch'
                    ? 'bg-amber-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Lote (Múltiplos Picklists)</span>
              </button>
              <button
                type="button"
                onClick={() => setScanMode('single')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  scanMode === 'single'
                    ? 'bg-amber-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Zap className="w-3 h-3" />
                <span>Individual (1 Caixa)</span>
              </button>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-3 text-xs text-zinc-400">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-emerald-400 font-semibold text-[11px]">Leitor Pronto</span>
            </span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-400 font-mono text-[11px]">Enter = Inserir</span>
          </div>
        </div>

        {/* ============================================================== */}
        {/* ALERTA DE DUPLICIDADE EM VERMELHO (DESTAQUE MÁXIMO PARA EXCEÇÃO) */}
        {duplicateBlockedError && (
          <div className="mx-4 mt-3 p-3.5 rounded-lg bg-red-950/90 border-2 border-red-500 text-red-100 shadow-xl animate-in fade-in duration-150">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-red-600 text-white">
                      Bip Duplicado Bloqueado
                    </span>
                    <span className="text-xs font-mono font-semibold text-red-200 bg-red-900/80 px-2 py-0.5 rounded border border-red-500/60">
                      Caixa: {duplicateBlockedError.caixa}
                    </span>
                    {duplicateBlockedError.pedido && (
                      <span className="text-xs font-mono font-semibold text-red-200 bg-red-900/80 px-2 py-0.5 rounded border border-red-500/60">
                        Pedido: {duplicateBlockedError.pedido}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white leading-snug">
                    {duplicateBlockedError.detalhes}
                  </p>
                  {duplicateBlockedError.separadorOriginal && (
                    <div className="text-xs text-red-200 flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-medium">
                      <span>1º registro para: <strong className="text-amber-300 font-bold">{duplicateBlockedError.separadorOriginal}</strong></span>
                      {duplicateBlockedError.dataOriginal && (
                        <span>Horário: <strong className="text-white">{duplicateBlockedError.dataOriginal}</strong></span>
                      )}
                      <span className="text-emerald-300">Registro original mantido</span>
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
                className="p-1 rounded bg-red-900/80 text-red-200 hover:text-white hover:bg-red-800 transition-colors shrink-0 cursor-pointer border border-red-500/40"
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
            {/* Top controls: Separator & Barcode Input */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
              {/* Separador Select */}
              <div className="lg:col-span-4">
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-zinc-400" />
                  <span>1. Separador Responsável *</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <select
                    required
                    value={batchSeparadorId}
                    onChange={e => setBatchSeparadorId(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-[#121214] border border-zinc-700 rounded-lg text-sm font-semibold text-zinc-100 focus:outline-none focus:border-amber-500 transition-colors"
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

              {/* Fast Barcode Continuous Scan Input - HERO PRINCIPAL DA TELA (NÍVEL 1) */}
              <div className="lg:col-span-8">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-2">
                    <span className="flex items-center gap-1.5">
                      <Barcode className="w-4 h-4 text-amber-400" />
                      2. Bipar Picklist / Caixa *
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400 bg-zinc-800/80 px-2 py-0.5 rounded border border-zinc-700/60 font-medium tracking-normal">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      Pronto para leitura
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPasteArea(!showPasteArea)}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200 font-medium flex items-center gap-1 transition-colors cursor-pointer"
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
                  <Barcode className="w-5 h-5 text-amber-400 absolute left-3 top-3" />
                  <input
                    ref={batchScanInputRef}
                    type="text"
                    autoFocus
                    placeholder="Bipe o código do picklist ou caixa aqui..."
                    value={batchScanInput}
                    onChange={e => {
                      setBatchScanInput(e.target.value.toUpperCase());
                      if (flashDuplicateAlert) setFlashDuplicateAlert(false);
                    }}
                    onKeyDown={handleBatchScanKeyDown}
                    className={`w-full pl-10 pr-32 py-2.5 bg-[#0c0c0e] border-2 rounded-lg text-base sm:text-lg font-mono font-bold placeholder-zinc-600 focus:outline-none transition-all uppercase ${
                      flashDuplicateAlert
                        ? 'border-red-500 ring-2 ring-red-500/50 text-red-200 bg-red-950/40'
                        : 'border-zinc-700 text-zinc-100 focus:border-amber-400 focus:ring-2 focus:ring-amber-500/20'
                    }`}
                  />
                  <button
                    type="submit"
                    className="absolute right-1.5 top-1.5 bottom-1.5 px-3.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs uppercase tracking-wide flex items-center gap-1 transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar</span>
                  </button>
                </form>
                <p className="text-[11px] text-zinc-500 mt-1 flex items-center justify-between">
                  <span>Leitura contínua ativa. Pressione Enter para adicionar à fila.</span>
                  <span className="text-zinc-600 hidden sm:inline">Cursor mantido no campo</span>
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
              <div className="p-3 rounded-lg bg-[#121214] border border-zinc-700/80 space-y-2 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5 text-zinc-400" />
                    Cole códigos de caixas ou picklists (linha por linha):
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
                  className="w-full p-2 bg-[#0e0e10] border border-zinc-700 rounded text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleProcessPastedCodes}
                    disabled={!batchPasteInput.trim()}
                    className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer border border-zinc-700"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>Processar Lista</span>
                  </button>
                </div>
              </div>
            )}

            {/* Scanned flash feedback */}
            {lastScannedFeedback && (
              <div className="p-2 rounded border border-zinc-800 bg-[#121214] text-xs flex items-center justify-between text-zinc-300 animate-in fade-in">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    Bipado: <strong className="font-mono text-zinc-100">{lastScannedFeedback.caixa}</strong> ({lastScannedFeedback.itens} itens) —{' '}
                    {lastScannedFeedback.found ? 'Localizado na Base' : 'Adicionado como avulso'}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500">Pronto para o próximo bip</span>
              </div>
            )}

            {/* BATCH QUEUE TABLE (NÍVEL 2 DA HIERARQUIA) */}
            <div className="space-y-2">
              <div className="rounded-lg border border-zinc-800 bg-[#121214] overflow-hidden">
                <div className="px-3 py-2 bg-[#141416] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-zinc-400">
                    <span className="font-semibold text-zinc-200 uppercase tracking-wider">
                      Fila de Picklists:
                    </span>
                    <span className="font-mono text-zinc-300">
                      {batchItems.length} {batchItems.length === 1 ? 'caixa' : 'caixas'} ({batchTotalItems} itens)
                    </span>
                    {batchDuplicateOrdersCount > 0 && (
                      <>
                        <span className="text-zinc-700 select-none">|</span>
                        <span className="text-red-400 font-semibold flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          {batchDuplicateOrdersCount} {batchDuplicateOrdersCount === 1 ? 'duplicado' : 'duplicados'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBatchFilterOnlyDuplicates(prev => !prev)}
                          className={`text-[11px] px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                            batchFilterOnlyDuplicates
                              ? 'bg-red-600 text-white border-red-500 font-bold'
                              : 'bg-red-950/40 text-red-300 hover:bg-red-900/60 border-red-500/40'
                          }`}
                        >
                          {batchFilterOnlyDuplicates ? 'Exibindo Duplicados' : 'Filtrar Duplicados'}
                        </button>
                      </>
                    )}
                  </div>

                  {batchItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearBatch}
                      className="text-xs text-zinc-500 hover:text-red-400 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar Fila</span>
                    </button>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto">
                  {batchItems.length === 0 ? (
                    <div className="py-6 text-center text-zinc-500 text-xs">
                      <Barcode className="w-6 h-6 mx-auto text-zinc-600 mb-1" />
                      <p className="font-medium text-zinc-400">Nenhum picklist na fila</p>
                      <p className="text-zinc-500 text-[11px] mt-0.5">
                        Bipe as caixas em sequência com o leitor para montar o lote.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[#101012] border-b border-zinc-800 text-zinc-400 font-semibold text-[11px] uppercase">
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
                      <tbody className="divide-y divide-zinc-800/60">
                        {displayedBatchItems.map((item, idx) => {
                          const isDuplicateInQueue = batchItems.some((other, oIdx) =>
                            oIdx !== idx && (
                              areCodesMatching(other.caixa, item.caixa) ||
                              (other.pedido && item.pedido && areCodesMatching(other.pedido, item.pedido)) ||
                              (other.caixa && item.pedido && areCodesMatching(other.caixa, item.pedido)) ||
                              (other.pedido && item.caixa && areCodesMatching(other.pedido, item.caixa))
                            )
                          );
                          const isDuplicado = Boolean(item.jaLancada || isDuplicateInQueue || findDuplicateInDb(item.caixa, item.pedido));

                          return (
                            <tr
                              key={item.tempId}
                              className={
                                isDuplicado
                                  ? "bg-red-950/40 border-l-4 border-l-red-500 hover:bg-red-900/40 transition-colors"
                                  : "hover:bg-zinc-800/40 transition-colors"
                              }
                            >
                              <td className={`py-1.5 px-3 font-mono text-[11px] ${isDuplicado ? 'text-red-400 font-bold' : 'text-zinc-500'}`}>
                                {batchItems.length - idx}
                              </td>
                              <td className={`py-1.5 px-3 font-mono font-semibold ${isDuplicado ? 'text-red-400 font-bold' : 'text-amber-400'}`}>
                                {item.caixa}
                              </td>
                              <td className={`py-1.5 px-3 font-mono ${isDuplicado ? 'text-red-300 font-bold' : 'text-zinc-300'}`}>
                                {item.pedido}
                              </td>
                              <td className={`py-1.5 px-3 text-center font-mono font-semibold ${isDuplicado ? 'text-red-200 font-bold' : 'text-zinc-200'}`}>
                                {item.itens}
                              </td>
                              <td className="py-1.5 px-3 text-zinc-400 truncate max-w-xs">
                                {item.rota ? (
                                  <span className={`px-1.5 py-0.5 rounded font-mono text-[11px] ${isDuplicado ? 'bg-red-900/60 text-red-200 border border-red-700' : 'bg-zinc-800 text-zinc-300'}`}>
                                    {item.rota}
                                  </span>
                                ) : (
                                  <span className="text-zinc-600">-</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-center">
                                {isDuplicado ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white inline-flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" />
                                    DUPLICADO
                                  </span>
                                ) : item.origem === 'base' ? (
                                  <span className="text-[11px] text-zinc-400">
                                    Na Base
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-zinc-500">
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
                                      ? 'text-red-400 hover:text-white hover:bg-red-600'
                                      : 'text-zinc-500 hover:text-red-400 hover:bg-zinc-800'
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
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2.5 border-t border-zinc-800">
                <div className="flex-1 w-full sm:w-auto">
                  <input
                    type="text"
                    placeholder="Observação opcional para todo o lote..."
                    value={batchObs}
                    onChange={e => setBatchObs(e.target.value)}
                    className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded text-xs text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2">
                  {batchItems.length > 0 && !batchSeparadorId && (
                    <span className="text-[11px] text-amber-400 font-medium flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      Selecione o separador
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleConfirmBatchLaunch}
                    disabled={saving || batchItems.length === 0}
                    className="w-full sm:w-auto px-5 py-2 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                  >
                    {saving ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Confirmando...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Confirmar Lote ({batchItems.length})</span>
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
          <form onSubmit={handleSingleSubmit} className="p-3.5 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
              {/* Caixa Barcode Input - HERO PRINCIPAL */}
              <div className="md:col-span-6">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-amber-400" />
                    <span>1. Código da Caixa *</span>
                  </label>
                  <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400 bg-zinc-800/80 px-2 py-0.5 rounded border border-zinc-700/60 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Pronto
                  </span>
                </div>
                <div className="relative">
                  <Barcode className="w-5 h-5 text-amber-400 absolute left-3 top-3" />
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
                    className={`w-full pl-10 pr-10 py-2.5 bg-[#0c0c0e] border-2 rounded-lg text-base sm:text-lg font-mono font-bold placeholder-zinc-600 focus:outline-none transition-all uppercase ${
                      flashDuplicateAlert
                        ? 'border-red-500 ring-2 ring-red-500/50 text-red-200 bg-red-950/40'
                        : 'border-zinc-700 text-zinc-100 focus:border-amber-400 focus:ring-2 focus:ring-amber-500/20'
                    }`}
                  />
                  {lookupLoading && (
                    <RefreshCw className="w-4 h-4 text-amber-400 animate-spin absolute right-3 top-3" />
                  )}
                </div>

                {/* ALERTA IMEDIATO DE DUPLICIDADE EM MODO INDIVIDUAL */}
                {duplicateBlockedError && (
                  <div className="mt-2 p-2.5 rounded-lg bg-red-950/90 border border-red-500 text-red-100 animate-in fade-in duration-150">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5 text-xs">
                          <p className="font-bold text-red-200 uppercase tracking-wide">
                            Bip Duplicado Bloqueado
                          </p>
                          <p className="font-medium text-red-100">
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
                        className="text-red-400 hover:text-white p-0.5 rounded hover:bg-red-900/60"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Separador Select */}
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-zinc-400" />
                  <span>2. Separador Responsável *</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <select
                    required
                    value={selectedSeparadorId}
                    onChange={e => setSelectedSeparadorId(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-[#121214] border border-zinc-700 rounded-lg text-sm font-semibold text-zinc-100 focus:outline-none focus:border-amber-500 transition-colors"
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
                  className="w-full py-2.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{saving ? '...' : 'Salvar'}</span>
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
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Últimas Bipagens Salvas:</span>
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
        <div className="p-3.5 border-b border-zinc-800 bg-[#121214] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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

          {/* Filter by Duplicates */}
          <div>
            <button
              type="button"
              onClick={() => setFilterOnlyDuplicates(prev => !prev)}
              className={`w-full py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                filterOnlyDuplicates
                  ? 'bg-red-600 text-white border-red-500 shadow-sm shadow-red-600/30'
                  : duplicateOrdersCount > 0
                    ? 'bg-red-500/10 hover:bg-red-500/20 text-red-400 border-red-500/30'
                    : 'bg-[#101012] hover:bg-zinc-800 text-zinc-400 border-zinc-700'
              }`}
              title="Filtrar lançamentos para exibir apenas pedidos duplicados"
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${filterOnlyDuplicates ? 'text-white' : duplicateOrdersCount > 0 ? 'text-red-400 animate-pulse' : 'text-zinc-500'}`} />
              <span>{filterOnlyDuplicates ? 'Exibindo Duplicados' : `Filtrar Duplicados (${duplicateOrdersCount})`}</span>
            </button>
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
                  const normPed = (item.pedido || '').trim().toUpperCase();
                  const isDuplicateOrder = Boolean(normPed && duplicateOrdersSet.has(normPed));

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isDuplicateOrder
                          ? 'bg-red-950/40 border-l-4 border-l-red-500 hover:bg-red-900/40 text-red-50'
                          : isSelected
                            ? 'bg-amber-500/15 border-l-2 border-amber-500 hover:bg-zinc-800/40'
                            : isVeryRecent
                              ? 'bg-amber-500/10 hover:bg-zinc-800/40'
                              : 'hover:bg-zinc-800/40'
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
                        <div className={`font-medium ${isDuplicateOrder ? 'text-red-200' : 'text-zinc-200'}`}>
                          {formatDateTimeSP(item.data)}
                        </div>
                        <div className="text-[10px] text-zinc-500">{formatRelativeSP(item.data)}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span className={`font-mono font-bold px-2 py-0.5 rounded border ${
                          isDuplicateOrder
                            ? 'bg-red-900/60 text-red-200 border-red-700'
                            : 'bg-zinc-900 text-amber-400 border-zinc-750'
                        }`}>
                          {item.caixa}
                        </span>
                      </td>

                      <td className="py-3 px-4 font-mono">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={isDuplicateOrder ? 'font-bold text-red-300' : 'text-zinc-300'}>
                            {item.pedido}
                          </span>
                          {isDuplicateOrder && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black bg-red-600 text-white border border-red-400 shadow-sm animate-pulse">
                              <AlertTriangle className="w-3 h-3 text-white shrink-0" />
                              DUPLICADO
                            </span>
                          )}
                        </div>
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

      {/* MODAL PARA AJUSTAR PARÂMETROS OPERACIONAIS */}
      {isEditingOperationalConfig && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#18181b] border border-zinc-700 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-zinc-400" />
                <h3 className="text-sm font-bold text-zinc-100 uppercase tracking-wider">
                  Ajustar Parâmetros da Operação
                </h3>
              </div>
              <button
                onClick={() => setIsEditingOperationalConfig(false)}
                className="text-zinc-400 hover:text-white p-1 rounded hover:bg-zinc-800 cursor-pointer"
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
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1 flex items-center justify-between">
                  <span>Pedidos Pendentes (Onda / Turno)</span>
                  <button
                    type="button"
                    onClick={() => setTempPendentes(caixasBaseStats?.total || totalCaixasBase || 1250)}
                    className="text-[10px] text-amber-400 hover:underline font-normal cursor-pointer"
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
                  className="w-full px-3 py-2 bg-[#101012] border border-zinc-700 rounded-lg text-sm font-mono font-bold text-zinc-100 focus:outline-none focus:border-amber-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[500, 1000, 1250, 2000, 5000].map(val => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTempPendentes(val)}
                      className="px-2 py-0.5 rounded text-[10px] bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-mono border border-zinc-700 cursor-pointer"
                    >
                      {val.toLocaleString('pt-BR')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1">
                  Meta por Colaborador (Peças/Caixas por Turno)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={tempMeta}
                  onChange={(e) => setTempMeta(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-[#101012] border border-zinc-700 rounded-lg text-base font-mono font-bold text-zinc-100 focus:outline-none focus:border-amber-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[24, 50, 100, 120, 150, 200].map(val => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTempMeta(val)}
                      className="px-2 py-0.5 rounded text-[10px] bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-mono border border-zinc-700 cursor-pointer"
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
                  ? (tempPendentes > 0 ? Math.max(1, Math.round(tempPendentes / tempMeta)) : 0)
                  : 0;
                const simSaldoPedidos = simCapacidade - tempPendentes;
                const simIsFolga = simSaldoPedidos >= 0;

                return (
                  <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 text-xs space-y-2">
                    <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                      <span>Cálculo WMS em Tempo Real</span>
                      <span className={simIsFolga ? 'text-emerald-400' : 'text-red-400'}>
                        {simIsFolga ? 'Folga Operacional' : 'Déficit Operacional'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-zinc-300 pt-1">
                      <div className="p-2 rounded-lg bg-[#141416] border border-zinc-800">
                        <span className="text-[10px] text-zinc-500 block uppercase">Capacidade Atual</span>
                        <strong className="font-mono text-sm text-zinc-100">{simCapacidade.toLocaleString('pt-BR')}</strong> pedidos
                      </div>
                      <div className="p-2 rounded-lg bg-[#141416] border border-zinc-800">
                        <span className="text-[10px] text-amber-500/80 block uppercase">Necessários</span>
                        <strong className="font-mono text-sm text-amber-300">{simNecessarios}</strong> colaboradores
                      </div>
                    </div>

                    <div className="flex items-center justify-between font-bold pt-1.5 border-t border-zinc-800">
                      <span className="text-zinc-400">Saldo de Capacidade:</span>
                      <span className={`font-mono text-sm ${simIsFolga ? 'text-emerald-400' : 'text-red-400'}`}>
                        {simSaldoPedidos > 0 ? `+${simSaldoPedidos}` : simSaldoPedidos} pedidos
                      </span>
                    </div>

                    <p className="text-[10px] text-zinc-500 pt-1 leading-normal italic">
                      "Com {tempPendentes} pedidos e produtividade de {tempMeta}/colab, são necessários {simNecessarios} colaboradores. Atualmente há {colaboradoresAtivos} ativos."
                    </p>
                  </div>
                );
              })()}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditingOperationalConfig(false)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold shadow-md shadow-amber-500/20 cursor-pointer"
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
