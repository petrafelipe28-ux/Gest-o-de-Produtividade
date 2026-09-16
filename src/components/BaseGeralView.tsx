import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import {
  Database,
  Upload,
  FileSpreadsheet,
  Download,
  Search,
  Plus,
  Trash2,
  Edit2,
  CheckCircle2,
  AlertCircle,
  FileText,
  Boxes,
  Sparkles,
  X,
  RefreshCw,
  MapPin,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight
} from 'lucide-react';
import { CaixaBase, ImportPreviewRow } from '../types';
import { formatDateTimeSP } from '../utils/dateUtils';
import { exportBaseGeral, downloadSampleBaseTemplate } from '../utils/exportUtils';
import { parseBaseFile } from '../utils/importParser';

function generatePageNumbers(current: number, total: number): (number | string)[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | string)[] = [];
  pages.push(1);

  if (current > 3) {
    pages.push('...');
  }

  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  for (let i = start; i <= end; i++) {
    pages.push(i);
  }

  if (current < total - 2) {
    pages.push('...');
  }

  pages.push(total);
  return pages;
}

export const BaseGeralView: React.FC = () => {
  const {
    caixasBase,
    totalCaixasBase,
    caixasBaseStats,
    isCaixasLoading,
    fetchCaixasBasePage,
    lancamentos,
    importCaixas,
    addOrUpdateCaixa,
    deleteCaixa,
    clearBaseGeral
  } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Preview Modal state
  const [previewData, setPreviewData] = useState<{
    rows: ImportPreviewRow[];
    headers: string[];
    mapping: any;
    summary: { total: number; novas: number; atualizar: number; invalidas: number };
  } | null>(null);

  // Manual Add/Edit Box Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingCaixa, setEditingCaixa] = useState<CaixaBase | null>(null);
  const [formCaixa, setFormCaixa] = useState('');
  const [formPedido, setFormPedido] = useState('');
  const [formItens, setFormItens] = useState<number>(1);
  const [formCepEntrega, setFormCepEntrega] = useState('');
  const [formRota, setFormRota] = useState('');

  // Batch Box Generator State (Sem limites)
  const [isBatchGenModalOpen, setIsBatchGenModalOpen] = useState(false);
  const [batchGenPrefix, setBatchGenPrefix] = useState('CX-');
  const [batchGenStartNum, setBatchGenStartNum] = useState<number>(1);
  const [batchGenQuantity, setBatchGenQuantity] = useState<number>(100);
  const [batchGenPedidoPrefix, setBatchGenPedidoPrefix] = useState('PED-');
  const [batchGenPedidoStartNum, setBatchGenPedidoStartNum] = useState<number>(500001);
  const [batchGenItensMode, setBatchGenItensMode] = useState<'random' | 'fixed'>('random');
  const [batchGenItensFixed, setBatchGenItensFixed] = useState<number>(20);
  const [batchGenItensMin, setBatchGenItensMin] = useState<number>(5);
  const [batchGenItensMax, setBatchGenItensMax] = useState<number>(45);
  const [batchGenRota, setBatchGenRota] = useState('SP-CAPITAL');
  const [isGeneratingBatch, setIsGeneratingBatch] = useState(false);

  // In-app Delete Box and Clear Confirmation Modals
  const [caixaToDelete, setCaixaToDelete] = useState<CaixaBase | null>(null);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Check which boxes have already been launched
  const launchedBoxesSet = new Set<string>(
    lancamentos.map(l => (l?.caixa ? l.caixa.trim().toUpperCase() : ''))
  );

  const handleFileSelect = async (file: File) => {
    setImportError(null);
    setImportSuccess(null);
    setImporting(true);

    try {
      const initialParsed = await parseBaseFile(file, new Set());
      const codes = initialParsed.rows.map(r => (r.caixa ? String(r.caixa).trim().toUpperCase() : ''));
      try {
        const checkRes = await fetch('/api/caixas_base_check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ caixas: codes })
        });
        if (checkRes.ok) {
          const { existing } = await checkRes.json();
          const existingSet = new Set<string>(existing || []);
          const reParsed = await parseBaseFile(file, existingSet);
          setPreviewData(reParsed);
          return;
        }
      } catch {
        // Fallback to initial parsed if check fails
      }
      setPreviewData(initialParsed);
    } catch (err: any) {
      setImportError(err.message || 'Erro ao processar arquivo. Verifique o formato (.xlsx ou .csv).');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleConfirmImport = async () => {
    if (!previewData) return;
    setImporting(true);
    try {
      const validRows = previewData.rows
        .filter(r => r.status !== 'invalido')
        .map(r => ({
          caixa: r.caixa,
          pedido: r.pedido,
          itens: r.itens,
          data_captacao: r.data_captacao,
          cep_entrega: r.cep_entrega || '',
          rota: r.rota || ''
        }));

      const res = await importCaixas(validRows);
      setImportSuccess(
        `Importação concluída com sucesso! ${res.inserted} novas caixas inseridas e ${res.updated} atualizadas (Total na Base: ${res.total}).`
      );
      setPreviewData(null);
      setTimeout(() => setImportSuccess(null), 6000);
    } catch (err: any) {
      setImportError(err.message || 'Erro ao salvar importação');
    } finally {
      setImporting(false);
    }
  };

  const handleOpenAdd = () => {
    setEditingCaixa(null);
    setFormCaixa('');
    setFormPedido('');
    setFormItens(1);
    setFormCepEntrega('');
    setFormRota('');
    setIsAddModalOpen(true);
  };

  const handleOpenBatchGen = () => {
    // Determine smart starting number
    let maxNum = 0;
    caixasBase.forEach(c => {
      const match = c.caixa.match(/\d+/);
      if (match) {
        const n = parseInt(match[0], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    setBatchGenStartNum(maxNum > 0 ? maxNum + 1 : 1);
    setBatchGenQuantity(100);
    setIsBatchGenModalOpen(true);
  };

  const handleGenerateBatchBoxes = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, batchGenQuantity || 1);
    setIsGeneratingBatch(true);

    try {
      const generatedRows: {
        caixa: string;
        pedido: string;
        itens: number;
        data_captacao: string;
        cep_entrega?: string;
        rota?: string;
      }[] = [];

      const nowIso = new Date().toISOString();
      const rotas = [
        batchGenRota || 'SP-CAPITAL-ZONA-SUL',
        'SP-INTERIOR-CAMPINAS',
        'SP-CAPITAL-LESTE',
        'MG-BELO-HORIZONTE',
        'RJ-CAPITAL',
        'PR-CURITIBA',
        'SC-JOINVILLE',
        'RS-PORTO-ALEGRE'
      ];

      for (let i = 0; i < qty; i++) {
        const boxNum = (batchGenStartNum || 1) + i;
        const padLen = boxNum >= 10000 ? 0 : 3;
        const boxCode = `${batchGenPrefix.trim().toUpperCase()}${padLen > 0 ? String(boxNum).padStart(padLen, '0') : boxNum}`;
        const orderNum = (batchGenPedidoStartNum || 500001) + i;
        const orderCode = `${batchGenPedidoPrefix.trim().toUpperCase()}${orderNum}`;

        let itemCount = batchGenItensFixed;
        if (batchGenItensMode === 'random') {
          const min = Math.max(1, batchGenItensMin || 1);
          const max = Math.max(min, batchGenItensMax || 45);
          itemCount = Math.floor(Math.random() * (max - min + 1)) + min;
        }

        generatedRows.push({
          caixa: boxCode,
          pedido: orderCode,
          itens: itemCount,
          data_captacao: nowIso,
          cep_entrega: '04571-010',
          rota: rotas[i % rotas.length]
        });
      }

      const res = await importCaixas(generatedRows);
      setFeedback({
        message: `Lote criado com sucesso! ${res.inserted} novas caixas inseridas e ${res.updated} atualizadas (Total na Base: ${res.total}). Sem limites!`,
        type: 'success'
      });
      setIsBatchGenModalOpen(false);
      setTimeout(() => setFeedback(null), 6000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao gerar lote de caixas',
        type: 'error'
      });
    } finally {
      setIsGeneratingBatch(false);
    }
  };

  const handleOpenEdit = (caixa: CaixaBase) => {
    setEditingCaixa(caixa);
    setFormCaixa(caixa.caixa);
    setFormPedido(caixa.pedido);
    setFormItens(caixa.itens);
    setFormCepEntrega(caixa.cep_entrega || '');
    setFormRota(caixa.rota || '');
    setIsAddModalOpen(true);
  };

  const handleSaveBox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCaixa.trim() || !formPedido.trim()) return;

    try {
      await addOrUpdateCaixa({
        caixa: formCaixa.trim().toUpperCase(),
        pedido: formPedido.trim(),
        itens: formItens || 1,
        data_captacao: editingCaixa ? editingCaixa.data_captacao : new Date().toISOString(),
        cep_entrega: formCepEntrega.trim() || undefined,
        rota: formRota.trim() || undefined
      });
      setCurrentPage(1);
      fetchCaixasBasePage({ page: 1, pageSize, search: searchTerm }).then(res => {
        if (res) {
          setServerTotal(res.total);
          setServerTotalPages(res.totalPages);
        }
      });
      setFeedback({
        message: `Caixa ${formCaixa.trim().toUpperCase()} salva na Base Geral com sucesso!`,
        type: 'success'
      });
      setIsAddModalOpen(false);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao salvar caixa na base',
        type: 'error'
      });
    }
  };

  const handleConfirmDeleteBox = async () => {
    if (!caixaToDelete) return;
    setIsDeleting(true);
    try {
      await deleteCaixa(caixaToDelete.id);
      setFeedback({
        message: `Caixa ${caixaToDelete.caixa} removida da Base Geral!`,
        type: 'success'
      });
      setCaixaToDelete(null);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao excluir caixa',
        type: 'error'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmClearBase = async () => {
    setIsDeleting(true);
    try {
      await clearBaseGeral();
      setFeedback({
        message: 'Base Geral de Caixas limpa com sucesso!',
        type: 'success'
      });
      setIsClearModalOpen(false);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao limpar base geral',
        type: 'error'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Pagination & Server-side state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [serverTotal, setServerTotal] = useState<number>(totalCaixasBase || 0);
  const [serverTotalPages, setServerTotalPages] = useState<number>(Math.max(1, Math.ceil((totalCaixasBase || 0) / 50)));
  const [pageJumpInput, setPageJumpInput] = useState<string>('');
  const [isPageLoading, setIsPageLoading] = useState<boolean>(false);

  const loadPage = useCallback(async (page: number, size?: number, searchVal?: string) => {
    setIsPageLoading(true);
    try {
      const activeSize = size || pageSize;
      const activeSearch = searchVal !== undefined ? searchVal : searchTerm;
      const res = await fetchCaixasBasePage({ page, pageSize: activeSize, search: activeSearch });
      if (res) {
        setCurrentPage(res.page || page);
        setServerTotal(res.total);
        setServerTotalPages(res.totalPages || Math.max(1, Math.ceil(res.total / activeSize)));
      }
    } catch (err: any) {
      console.error('Erro ao carregar página da base:', err);
    } finally {
      setIsPageLoading(false);
    }
  }, [fetchCaixasBasePage, pageSize, searchTerm]);

  // Carrega página 1 na inicialização
  useEffect(() => {
    loadPage(1, pageSize);
  }, []);

  const handleSearchChange = (val: string) => {
    setSearchTerm(val);
    setCurrentPage(1);
    loadPage(1, pageSize, val);
  };

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > serverTotalPages || newPage === currentPage || isPageLoading) return;
    setCurrentPage(newPage);
    loadPage(newPage, pageSize);
  };

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setCurrentPage(1);
    loadPage(1, newSize);
  };

  const handleJumpToPage = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseInt(pageJumpInput.trim(), 10);
    if (!isNaN(target) && target >= 1 && target <= serverTotalPages) {
      handlePageChange(target);
      setPageJumpInput('');
    }
  };

  const displayedCaixas = caixasBase;

  const totalSeparadas = caixasBaseStats?.totalSeparadas || 0;
  const totalPendentes = caixasBaseStats?.totalPendentes !== undefined
    ? caixasBaseStats.totalPendentes
    : (totalCaixasBase || 0) - totalSeparadas;

  return (
    <div className="space-y-6">
      {/* FEEDBACK BANNER */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between shadow-lg animate-in fade-in slide-in-from-top-2 duration-200 ${
            feedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-red-950/40 border-red-500/40 text-red-200'
          }`}
        >
          <div className="flex items-center gap-3">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            )}
            <span className="text-sm font-medium">{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="p-1 hover:bg-black/20 rounded text-xs opacity-75 hover:opacity-100 transition-opacity"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION 1: IMPORT UPLOAD ZONE */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-bold text-[#F7EFE5] flex items-center gap-2">
              <Upload className="w-4 h-4 text-[#E08B2B]" />
              Importação da Base Geral Diária (.xlsx / .csv)
            </h2>
            <p className="text-xs text-[#D4C3B3] mt-1">
              O sistema detecta automaticamente os cabeçalhos: <strong className="text-[#F7EFE5]">Caixa</strong>, <strong className="text-[#F7EFE5]">Pedido</strong>, <strong className="text-[#F7EFE5]">Itens</strong>, <strong className="text-[#F7EFE5]">Data Captação</strong>, <strong className="text-[#F7EFE5]">Cep entrega</strong> e <strong className="text-[#F7EFE5]">Rota</strong> (Conforme LGPD, sem dados pessoais).
            </p>
          </div>

          {/* Template download buttons */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#D4C3B3] font-medium">Baixar Modelo:</span>
            <button
              onClick={() => downloadSampleBaseTemplate('xlsx')}
              className="px-2.5 py-1 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-xs flex items-center gap-1 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#2D8A66]" />
              <span>Modelo .xlsx</span>
            </button>
            <button
              onClick={() => downloadSampleBaseTemplate('csv')}
              className="px-2.5 py-1 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-xs flex items-center gap-1 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#E08B2B]" />
              <span>Modelo .csv</span>
            </button>
          </div>
        </div>

        {/* Drag & Drop Box */}
        <div
          onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
            isDragging
              ? 'border-[#E08B2B] bg-[#E08B2B]/10'
              : 'border-[rgba(230,215,195,0.25)] hover:border-[#E08B2B] bg-[#1D101D] hover:bg-[#281828]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx, .xls, .csv"
            className="hidden"
            onChange={e => {
              if (e.target.files && e.target.files.length > 0) {
                handleFileSelect(e.target.files[0]);
              }
            }}
          />

          <div className="flex flex-col items-center justify-center gap-2 text-[#D4C3B3]">
            <div className="p-3 rounded-full bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30">
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F7EFE5]">
                Arraste o arquivo Excel (.xlsx) ou CSV aqui, ou clique para selecionar
              </p>
              <p className="text-xs text-[#D4C3B3] mt-1">
                Estrutura recomendada: <strong className="text-[#F7EFE5]">Caixa</strong>, <strong className="text-[#F7EFE5]">Pedido</strong>, <strong className="text-[#F7EFE5]">Itens</strong>, <strong className="text-[#F7EFE5]">Data Captação</strong>, <strong className="text-[#F7EFE5]">Cep entrega</strong> e <strong className="text-[#F7EFE5]">Rota</strong>
              </p>
            </div>
          </div>
        </div>

        {importSuccess && (
          <div className="mt-3 p-3 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 text-[#2D8A66] text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#2D8A66] shrink-0" />
            <span>{importSuccess}</span>
          </div>
        )}

        {importError && (
          <div className="mt-3 p-3 rounded-[6px] bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#9E3B4D] shrink-0" />
            <span>{importError}</span>
          </div>
        )}
      </div>

      {/* SECTION 2: STATS & ACTION CONTROLS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-[#D4C3B3] block font-medium">Total de Caixas na Base</span>
            <span className="text-2xl font-bold font-mono text-[#F7EFE5] mt-1 block">
              {(caixasBaseStats?.total || totalCaixasBase || 12056).toLocaleString('pt-BR')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 flex items-center justify-center">
            <Database className="w-5 h-5 text-[#E08B2B]" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-[#D4C3B3] block font-medium">Caixas Separadas (Lançadas)</span>
            <span className="text-2xl font-bold font-mono text-[#2D8A66] mt-1 block">
              {totalSeparadas.toLocaleString('pt-BR')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5 text-[#2D8A66]" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-[#D4C3B3] block font-medium">Caixas Pendentes</span>
            <span className="text-2xl font-bold font-mono text-[#E08B2B] mt-1 block">
              {totalPendentes.toLocaleString('pt-BR')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 flex items-center justify-center">
            <Boxes className="w-5 h-5 text-[#E08B2B]" />
          </div>
        </div>
      </div>

      {/* SECTION 3: BASE TABLE */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl shadow-xl overflow-hidden">
        {/* Header toolbar */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex flex-wrap items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#D4C3B3] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por caixa, pedido, rota ou destino..."
              value={searchTerm}
              onChange={e => handleSearchChange(e.target.value)}
              className="w-full pl-9 pr-9 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] placeholder-[#D4C3B3]/60 focus:outline-none focus:border-[#E08B2B] transition-colors"
            />
            {isPageLoading && (
              <RefreshCw className="w-3.5 h-3.5 text-[#E08B2B] animate-spin absolute right-3 top-2.5" />
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleOpenBatchGen}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.2)] text-xs font-semibold transition-colors cursor-pointer shadow-sm"
              title="Gerar centenas ou milhares de caixas em lote sem limite"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E08B2B]" />
              <span>Gerar Lote de Caixas</span>
            </button>

            <button
              onClick={handleOpenAdd}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold transition-colors cursor-pointer shadow-md shadow-[#E08B2B]/20"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Caixa Manual</span>
            </button>

            <button
              onClick={() => {
                const searchParam = searchTerm ? `&search=${encodeURIComponent(searchTerm)}` : '';
                window.location.href = `/api/caixas_base_export?format=xlsx${searchParam}`;
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#2D8A66] border border-[#2D8A66]/40 text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar Base Geral completa para Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              onClick={() => {
                const searchParam = searchTerm ? `&search=${encodeURIComponent(searchTerm)}` : '';
                window.location.href = `/api/caixas_base_export?format=csv${searchParam}`;
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar Base Geral completa para CSV"
            >
              <Download className="w-3.5 h-3.5 text-[#D4C3B3]" />
              <span>CSV</span>
            </button>

            {(totalCaixasBase || 12056) > 0 && (
              <button
                onClick={() => setIsClearModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#9E3B4D]/20 hover:bg-[#9E3B4D]/30 text-[#9E3B4D] border border-[#9E3B4D]/40 text-xs font-semibold transition-colors cursor-pointer"
                title="Limpar todas as caixas da base"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Limpar Base</span>
              </button>
            )}
          </div>
        </div>

        {/* Table - 6 main columns from CD spreadsheet: Caixa, Pedido, Itens, Data Captação, Cep entrega, Rota */}
        <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] text-[#D4C3B3] font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Caixa</th>
                <th className="py-3 px-4">Pedido</th>
                <th className="py-3 px-4 text-center">Itens</th>
                <th className="py-3 px-4">Data Captação</th>
                <th className="py-3 px-4">Cep entrega</th>
                <th className="py-3 px-4">Rota</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(230,215,195,0.08)]">
              {displayedCaixas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#D4C3B3]">
                    <Database className="w-8 h-8 mx-auto text-[#D4C3B3]/40 mb-2" />
                    <p className="font-semibold text-[#F7EFE5]">
                      {isPageLoading ? 'Carregando caixas...' : 'Nenhuma caixa encontrada na Base Geral'}
                    </p>
                    <p className="text-xs text-[#D4C3B3] mt-0.5">
                      {searchTerm ? 'Tente buscar por outro termo ou limpe o campo de busca.' : 'Importe uma planilha (.xlsx/.csv) acima ou clique em "Nova Caixa Manual".'}
                    </p>
                  </td>
                </tr>
              ) : (
                displayedCaixas.map(c => {
                  const isSeparada = launchedBoxesSet.has((c?.caixa || '').trim().toUpperCase());
                  return (
                    <tr key={c.id} className="hover:bg-[#2C1A2C] transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-[#F7EFE5]">
                        {c.caixa}
                      </td>

                      <td className="py-2.5 px-4 font-mono text-[#F7EFE5]">
                        {c.pedido}
                      </td>

                      <td className="py-2.5 px-4 text-center font-mono font-extrabold text-[#F7EFE5]">
                        <span className="px-2 py-0.5 rounded-[4px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)]">
                          {c.itens}
                        </span>
                      </td>

                      <td className="py-2.5 px-4 text-[#D4C3B3] font-mono text-[11px]">
                        {formatDateTimeSP(c.data_captacao)}
                      </td>

                      <td className="py-2.5 px-4 font-mono text-xs text-[#E08B2B]">
                        {c.cep_entrega ? (
                          <span className="px-2 py-0.5 rounded-[4px] bg-[#1A0E1A] text-[#E08B2B] border border-[rgba(230,215,195,0.15)]">
                            {c.cep_entrega}
                          </span>
                        ) : (
                          <span className="text-[#D4C3B3]/40">-</span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 font-mono text-xs text-[#F7EFE5]">
                        {c.rota ? (
                          <span className="px-2 py-0.5 rounded-[4px] bg-[#1A0E1A] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)]">
                            {c.rota}
                          </span>
                        ) : (
                          <span className="text-[#D4C3B3]/40">-</span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 text-center">
                        {isSeparada ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/40 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Separada
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#E08B2B]/20 text-[#E08B2B] border border-[#E08B2B]/40 inline-flex items-center gap-1">
                            <Boxes className="w-3 h-3" />
                            Pendente
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEdit(c)}
                          className="p-1.5 text-[#D4C3B3] hover:text-[#E08B2B] hover:bg-[#2C1A2C] rounded-[4px] mr-1 transition-colors cursor-pointer"
                          title="Editar Caixa"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setCaixaToDelete(c)}
                          className="p-1.5 text-[#D4C3B3] hover:text-[#9E3B4D] hover:bg-[#2C1A2C] rounded-[4px] transition-colors cursor-pointer"
                          title="Remover da Base"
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

        {/* Footer with Full Multi-Page Pagination Controls */}
        <div className="px-4 py-3 border-t border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex flex-wrap items-center justify-between gap-4 text-xs text-[#D4C3B3]">
          {/* Informações da página e registros */}
          <div className="flex items-center gap-3">
            <span className="text-[#D4C3B3]">
              Mostrando <strong className="text-[#F7EFE5] font-mono">{serverTotal === 0 ? 0 : (currentPage - 1) * pageSize + 1}</strong> a{' '}
              <strong className="text-[#F7EFE5] font-mono">{Math.min(currentPage * pageSize, serverTotal)}</strong> de{' '}
              <strong className="text-[#E08B2B] font-bold font-mono">{serverTotal.toLocaleString('pt-BR')}</strong> caixas
              {' '}(Página <strong className="text-[#E08B2B] font-mono">{currentPage}</strong> de <strong className="text-[#F7EFE5] font-mono">{serverTotalPages}</strong>)
            </span>
            {(isPageLoading || isCaixasLoading) && (
              <span className="flex items-center gap-1.5 text-[#E08B2B] text-[11px]">
                <RefreshCw className="w-3 h-3 animate-spin" />
                <span>Carregando...</span>
              </span>
            )}
          </div>

          {/* Controles de Navegação de Páginas Numeradas */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Seletor de itens por página */}
            <div className="flex items-center gap-1.5 mr-2">
              <span className="text-[11px] text-[#D4C3B3]/70">Exibir:</span>
              <select
                value={pageSize}
                onChange={e => handlePageSizeChange(Number(e.target.value))}
                className="bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] rounded-[4px] px-2 py-1 text-xs text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B] cursor-pointer"
              >
                <option value={50}>50 / pág</option>
                <option value={100}>100 / pág</option>
                <option value={200}>200 / pág</option>
              </select>
            </div>

            {/* Primeira página */}
            <button
              onClick={() => handlePageChange(1)}
              disabled={currentPage === 1 || isPageLoading}
              className="p-1.5 rounded-[4px] bg-[#2C1A2C] hover:bg-[#E08B2B] hover:text-[#140C14] disabled:opacity-30 disabled:hover:bg-[#2C1A2C] disabled:hover:text-[#D4C3B3] disabled:cursor-not-allowed text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
              title="Primeira Página"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>

            {/* Página anterior */}
            <button
              id="btnAnterior"
              onClick={() => handlePageChange(currentPage - 1)}
              disabled={currentPage === 1 || isPageLoading}
              className="flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-[#2C1A2C] hover:bg-[#E08B2B] hover:text-[#140C14] disabled:opacity-30 disabled:hover:bg-[#2C1A2C] disabled:hover:text-[#D4C3B3] disabled:cursor-not-allowed text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer text-xs font-semibold"
              title="Página Anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>

            {/* Botões numéricos de página */}
            <div className="flex items-center gap-1">
              {generatePageNumbers(currentPage, serverTotalPages).map((p, idx) => {
                if (p === '...') {
                  return (
                    <span key={`ellipsis-${idx}`} className="px-1.5 py-0.5 text-[#D4C3B3]/50 select-none">
                      ...
                    </span>
                  );
                }
                const pageNum = p as number;
                const isActive = pageNum === currentPage;
                return (
                  <button
                    key={`page-${pageNum}`}
                    onClick={() => handlePageChange(pageNum)}
                    disabled={isPageLoading}
                    className={`min-w-[28px] h-7 px-1.5 rounded-[4px] text-xs font-mono font-bold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#E08B2B] text-[#140C14] shadow-sm shadow-[#E08B2B]/30'
                        : 'bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)]'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>

            {/* Próxima página */}
            <button
              id="btnProxima"
              onClick={() => handlePageChange(currentPage + 1)}
              disabled={currentPage === serverTotalPages || isPageLoading}
              className="flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-[#2C1A2C] hover:bg-[#E08B2B] hover:text-[#140C14] disabled:opacity-30 disabled:hover:bg-[#2C1A2C] disabled:hover:text-[#D4C3B3] disabled:cursor-not-allowed text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer text-xs font-semibold"
              title="Próxima Página"
            >
              <span>Próxima</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {/* Última página */}
            <button
              onClick={() => handlePageChange(serverTotalPages)}
              disabled={currentPage === serverTotalPages || isPageLoading}
              className="p-1.5 rounded-[4px] bg-[#2C1A2C] hover:bg-[#E08B2B] hover:text-[#140C14] disabled:opacity-30 disabled:hover:bg-[#2C1A2C] disabled:hover:text-[#D4C3B3] disabled:cursor-not-allowed text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
              title="Última Página"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>

            {/* Formulário Ir para página */}
            {serverTotalPages > 1 && (
              <form onSubmit={handleJumpToPage} className="flex items-center gap-1 ml-2">
                <span className="text-[11px] text-[#D4C3B3]/70">Ir:</span>
                <input
                  type="number"
                  min={1}
                  max={serverTotalPages}
                  value={pageJumpInput}
                  onChange={e => setPageJumpInput(e.target.value)}
                  placeholder={String(currentPage)}
                  className="w-12 px-1.5 py-1 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[4px] text-xs text-center font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
                <button
                  type="submit"
                  disabled={!pageJumpInput.trim() || isPageLoading}
                  className="px-2 py-1 bg-[#2C1A2C] hover:bg-[#E08B2B] hover:text-[#140C14] disabled:opacity-30 disabled:hover:bg-[#2C1A2C] disabled:hover:text-[#D4C3B3] text-[#F7EFE5] text-[11px] font-bold rounded-[4px] transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                >
                  Ir
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* IMPORT PREVIEW MODAL */}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-5xl shadow-2xl p-6 text-[#F7EFE5] max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between pb-3 border-b border-[rgba(230,215,195,0.15)]">
              <div>
                <h3 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#E08B2B]" />
                  Pré-visualização e Mapeamento da Base Geral
                </h3>
                <p className="text-xs text-[#D4C3B3] mt-0.5">
                  Verifique as colunas detectadas automaticamente (Caixa, Pedido, Itens, Data Captação, Cep entrega, Rota).
                </p>
              </div>
              <button
                onClick={() => setPreviewData(null)}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] rounded cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mapped summary badges */}
            <div className="grid grid-cols-3 gap-3 my-4">
              <div className="p-3 rounded-[6px] bg-[#2D8A66]/15 border border-[#2D8A66]/30 text-[#2D8A66] text-xs">
                <span className="block text-[10px] uppercase font-bold text-[#2D8A66]">Novas Caixas</span>
                <strong className="text-xl font-mono text-[#F7EFE5]">{previewData.summary.novas}</strong> caixas
              </div>

              <div className="p-3 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 text-[#E08B2B] text-xs">
                <span className="block text-[10px] uppercase font-bold text-[#E08B2B]">Caixas a Atualizar</span>
                <strong className="text-xl font-mono text-[#F7EFE5]">{previewData.summary.atualizar}</strong> caixas
              </div>

              <div className="p-3 rounded-[6px] bg-[#1D101D] border border-[rgba(230,215,195,0.15)] text-[#D4C3B3] text-xs">
                <span className="block text-[10px] uppercase font-bold text-[#D4C3B3]">Total Detectado</span>
                <strong className="text-xl font-mono text-[#F7EFE5]">{previewData.summary.total}</strong> linhas
              </div>
            </div>

            {/* Preview table (first 50 rows) */}
            <div className="flex-1 overflow-y-auto border border-[rgba(230,215,195,0.15)] rounded-[6px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] text-[#D4C3B3] font-semibold">
                  <tr>
                    <th className="p-2.5">Ação</th>
                    <th className="p-2.5">Caixa</th>
                    <th className="p-2.5">Pedido</th>
                    <th className="p-2.5 text-center">Itens</th>
                    <th className="p-2.5">Data Captação</th>
                    <th className="p-2.5">Cep entrega</th>
                    <th className="p-2.5">Rota</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(230,215,195,0.08)]">
                  {previewData.rows.slice(0, 50).map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#2C1A2C]">
                      <td className="p-2.5">
                        {row.status === 'novo' ? (
                          <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-bold bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/40">
                            Inserir
                          </span>
                        ) : row.status === 'atualizar' ? (
                          <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-bold bg-[#E08B2B]/20 text-[#E08B2B] border border-[#E08B2B]/40">
                            Atualizar
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-bold bg-[#9E3B4D]/20 text-[#9E3B4D] border border-[#9E3B4D]/40">
                            Inválido
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-mono font-bold text-[#E08B2B]">{row.caixa}</td>
                      <td className="p-2.5 font-mono text-[#F7EFE5]">{row.pedido}</td>
                      <td className="p-2.5 text-center font-mono font-bold text-[#F7EFE5]">{row.itens}</td>
                      <td className="p-2.5 font-mono text-[#D4C3B3]">{row.data_captacao ? formatDateTimeSP(row.data_captacao) : '-'}</td>
                      <td className="p-2.5 font-mono text-[#E08B2B]">{row.cep_entrega || '-'}</td>
                      <td className="p-2.5 font-mono text-[#F7EFE5]">{row.rota || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {previewData.rows.length > 50 && (
              <p className="text-[11px] text-[#D4C3B3]/80 mt-2 text-center">
                Exibindo as primeiras 50 linhas de {previewData.rows.length} no total.
              </p>
            )}

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[rgba(230,215,195,0.15)] mt-3">
              <button
                onClick={() => setPreviewData(null)}
                className="px-4 py-2 bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold rounded-[6px] transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmImport}
                disabled={importing}
                className="px-5 py-2 bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold rounded-[6px] flex items-center gap-1.5 shadow-lg shadow-[#E08B2B]/20 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {importing ? 'Salvando na Base...' : 'Confirmar e Importar para Base'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT BOX MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.15)] mb-4">
              <h3 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                <Boxes className="w-4 h-4 text-[#E08B2B]" />
                {editingCaixa ? `Editar Caixa ${editingCaixa.caixa}` : 'Cadastrar Nova Caixa na Base'}
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] rounded cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBox} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Código da Caixa (Chave Única) *
                </label>
                <input
                  type="text"
                  required
                  value={formCaixa}
                  onChange={e => setFormCaixa(e.target.value.toUpperCase())}
                  placeholder="ex: CX-200100"
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] uppercase focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Número do Pedido *
                </label>
                <input
                  type="text"
                  required
                  value={formPedido}
                  onChange={e => setFormPedido(e.target.value)}
                  placeholder="ex: PED-700300"
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Quantidade de Itens *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={formItens}
                  onChange={e => setFormItens(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Cep entrega
                </label>
                <input
                  type="text"
                  value={formCepEntrega}
                  onChange={e => setFormCepEntrega(e.target.value)}
                  placeholder="ex: 04571-010"
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Rota
                </label>
                <input
                  type="text"
                  value={formRota}
                  onChange={e => setFormRota(e.target.value)}
                  placeholder="ex: ROTA 01 - SP SUL"
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[rgba(230,215,195,0.15)]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold transition-colors cursor-pointer"
                >
                  Salvar Caixa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: GERADOR DE CAIXAS EM LOTE (SEM LIMITES) */}
      {isBatchGenModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-lg shadow-2xl p-6 text-[#F7EFE5] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.15)] mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                    Gerador de Caixas em Lote
                    <span className="px-2 py-0.5 rounded-full bg-[#2D8A66]/20 text-[#2D8A66] text-[10px] font-bold uppercase">Sem Limites</span>
                  </h3>
                  <p className="text-xs text-[#D4C3B3]">
                    Gere centenas ou milhares de caixas sequenciais automaticamente
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsBatchGenModalOpen(false)}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] rounded cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateBatchBoxes} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                    Prefixo da Caixa
                  </label>
                  <input
                    type="text"
                    required
                    value={batchGenPrefix}
                    onChange={e => setBatchGenPrefix(e.target.value.toUpperCase())}
                    placeholder="CX-"
                    className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono font-bold text-[#E08B2B] uppercase focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                    Número Inicial
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={batchGenStartNum}
                    onChange={e => setBatchGenStartNum(parseInt(e.target.value, 10) || 1)}
                    className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1 flex items-center justify-between">
                  <span>Quantidade de Caixas a Gerar *</span>
                  <span className="text-[11px] text-[#E08B2B] font-bold">Livre (1 a 10.000+)</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    required
                    value={batchGenQuantity}
                    onChange={e => setBatchGenQuantity(parseInt(e.target.value, 10) || 1)}
                    className="flex-1 px-3 py-2 bg-[#1A0E1A] border-2 border-[#E08B2B]/60 rounded-[6px] text-sm font-mono font-bold text-[#E08B2B] focus:outline-none focus:border-[#E08B2B]"
                  />
                  <div className="flex gap-1">
                    {[50, 100, 250, 500, 1000].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setBatchGenQuantity(n)}
                        className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-bold border transition-colors cursor-pointer ${
                          batchGenQuantity === n
                            ? 'bg-[#E08B2B] text-[#140C14] border-[#E08B2B]'
                            : 'bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border-[rgba(230,215,195,0.15)]'
                        }`}
                      >
                        +{n}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-[#D4C3B3] mt-1">
                  Exemplo de códigos que serão gerados: <strong className="text-[#E08B2B] font-mono">{batchGenPrefix}{batchGenStartNum}</strong> até <strong className="text-[#E08B2B] font-mono">{batchGenPrefix}{(batchGenStartNum || 1) + (batchGenQuantity || 1) - 1}</strong>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                    Prefixo do Pedido
                  </label>
                  <input
                    type="text"
                    required
                    value={batchGenPedidoPrefix}
                    onChange={e => setBatchGenPedidoPrefix(e.target.value.toUpperCase())}
                    placeholder="PED-"
                    className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] uppercase focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                    Pedido Inicial
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={batchGenPedidoStartNum}
                    onChange={e => setBatchGenPedidoStartNum(parseInt(e.target.value, 10) || 500001)}
                    className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1.5">
                  Quantidade de Itens por Caixa
                </label>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <label className={`flex items-center gap-2 p-2.5 rounded-[6px] border text-xs cursor-pointer ${batchGenItensMode === 'random' ? 'bg-[#E08B2B]/15 border-[#E08B2B]/50 text-[#F7EFE5]' : 'bg-[#1D101D] border-[rgba(230,215,195,0.15)] text-[#D4C3B3]'}`}>
                    <input
                      type="radio"
                      name="itensMode"
                      checked={batchGenItensMode === 'random'}
                      onChange={() => setBatchGenItensMode('random')}
                      className="accent-[#E08B2B]"
                    />
                    <span>Aleatório entre faixa</span>
                  </label>
                  <label className={`flex items-center gap-2 p-2.5 rounded-[6px] border text-xs cursor-pointer ${batchGenItensMode === 'fixed' ? 'bg-[#E08B2B]/15 border-[#E08B2B]/50 text-[#F7EFE5]' : 'bg-[#1D101D] border-[rgba(230,215,195,0.15)] text-[#D4C3B3]'}`}>
                    <input
                      type="radio"
                      name="itensMode"
                      checked={batchGenItensMode === 'fixed'}
                      onChange={() => setBatchGenItensMode('fixed')}
                      className="accent-[#E08B2B]"
                    />
                    <span>Quantidade Fixa</span>
                  </label>
                </div>

                {batchGenItensMode === 'random' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#D4C3B3] mb-0.5">Mínimo de Itens</label>
                      <input
                        type="number"
                        min="1"
                        value={batchGenItensMin}
                        onChange={e => setBatchGenItensMin(parseInt(e.target.value, 10) || 1)}
                        className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#D4C3B3] mb-0.5">Máximo de Itens</label>
                      <input
                        type="number"
                        min="1"
                        value={batchGenItensMax}
                        onChange={e => setBatchGenItensMax(parseInt(e.target.value, 10) || 50)}
                        className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] text-[#D4C3B3] mb-0.5">Itens por Caixa</label>
                    <input
                      type="number"
                      min="1"
                      value={batchGenItensFixed}
                      onChange={e => setBatchGenItensFixed(parseInt(e.target.value, 10) || 1)}
                      className="w-full px-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D4C3B3] mb-1">
                  Rota / Região Padrão
                </label>
                <input
                  type="text"
                  value={batchGenRota}
                  onChange={e => setBatchGenRota(e.target.value)}
                  placeholder="ex: SP-CAPITAL-ZONA-SUL"
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs font-mono text-[#F7EFE5] focus:outline-none focus:border-[#E08B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[rgba(230,215,195,0.15)]">
                <button
                  type="button"
                  onClick={() => setIsBatchGenModalOpen(false)}
                  disabled={isGeneratingBatch}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer border border-[rgba(230,215,195,0.15)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isGeneratingBatch}
                  className="px-5 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold transition-colors cursor-pointer shadow-lg shadow-[#E08B2B]/20 flex items-center gap-1.5"
                >
                  {isGeneratingBatch ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Gerando Lote...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Gerar {batchGenQuantity} Caixas na Base</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE SINGLE BOX CONFIRMATION */}
      {caixaToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[#9E3B4D]/40 rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-[#9E3B4D]/20 border border-[#9E3B4D]/30 text-[#9E3B4D] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-[#F7EFE5]">
                  Excluir Caixa da Base Geral?
                </h3>
                <p className="text-xs text-[#D4C3B3] mt-0.5">
                  Deseja remover a caixa <strong className="text-[#E08B2B] font-mono">{caixaToDelete.caixa}</strong> (Pedido: {caixaToDelete.pedido})?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCaixaToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors border border-[rgba(230,215,195,0.15)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBox}
                disabled={isDeleting}
                className="px-4 py-2 rounded-[6px] bg-[#9E3B4D] hover:bg-[#853241] text-white text-xs font-bold shadow-md shadow-[#9E3B4D]/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir Caixa</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CLEAR ENTIRE BASE CONFIRMATION */}
      {isClearModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[#9E3B4D]/50 rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-[#9E3B4D]/20 border border-[#9E3B4D]/30 text-[#9E3B4D] flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-[#9E3B4D]">
                  Limpar Toda a Base Geral?
                </h3>
                <p className="text-xs text-[#D4C3B3] mt-1">
                  Esta ação removerá todas as <strong className="text-[#F7EFE5]">{(caixasBaseStats?.total || totalCaixasBase || 12056).toLocaleString('pt-BR')}</strong> caixas cadastradas na Base Geral.
                  Lançamentos de produtividade já realizados nos separadores <strong className="text-[#F7EFE5]">não serão apagados</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[rgba(230,215,195,0.15)]">
              <button
                type="button"
                onClick={() => setIsClearModalOpen(false)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold transition-colors border border-[rgba(230,215,195,0.15)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmClearBase}
                disabled={isDeleting}
                className="px-5 py-2 rounded-[6px] bg-[#9E3B4D] hover:bg-[#853241] text-white text-xs font-bold shadow-md shadow-[#9E3B4D]/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Limpando Base...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirmar Limpeza Total</span>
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
