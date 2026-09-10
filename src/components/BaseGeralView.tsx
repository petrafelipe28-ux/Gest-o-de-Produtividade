import React, { useState, useRef, useEffect } from 'react';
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
  const [serverTotal, setServerTotal] = useState<number>(totalCaixasBase || 12056);
  const [serverTotalPages, setServerTotalPages] = useState<number>(Math.ceil((totalCaixasBase || 12056) / 50));
  const [pageJumpInput, setPageJumpInput] = useState<string>('');

  // Fetch paginated data from server when page, pageSize, or search changes
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCaixasBasePage({
        page: currentPage,
        pageSize: pageSize > 0 ? pageSize : 100000,
        search: searchTerm
      }).then(res => {
        if (res) {
          setServerTotal(res.total);
          setServerTotalPages(res.totalPages);
        }
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [currentPage, pageSize, searchTerm, fetchCaixasBasePage]);

  const totalPages = pageSize > 0 ? (serverTotalPages || Math.ceil(serverTotal / pageSize) || 1) : 1;
  const safeCurrentPage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));
  const displayedCaixas = caixasBase;

  const totalSeparadas = caixasBaseStats?.totalSeparadas || 0;
  const totalPendentes = caixasBaseStats?.totalPendentes !== undefined
    ? caixasBaseStats.totalPendentes
    : (totalCaixasBase || 12056) - totalSeparadas;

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
      <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-400" />
              Importação da Base Geral Diária (.xlsx / .csv)
            </h2>
            <p className="text-xs text-zinc-400">
              O sistema detecta automaticamente os cabeçalhos: <strong>Caixa</strong>, <strong>Pedido</strong>, <strong>Itens</strong>, <strong>Data Captação</strong>, <strong>Cep entrega</strong> e <strong>Rota</strong> (Conforme LGPD, sem dados pessoais).
            </p>
          </div>

          {/* Template download buttons */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 font-medium">Baixar Modelo:</span>
            <button
              onClick={() => downloadSampleBaseTemplate('xlsx')}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-xs flex items-center gap-1 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>Modelo .xlsx</span>
            </button>
            <button
              onClick={() => downloadSampleBaseTemplate('csv')}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-xs flex items-center gap-1 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-sky-400" />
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
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-zinc-700 hover:border-amber-500/60 bg-[#121214] hover:bg-[#151518]'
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

          <div className="flex flex-col items-center justify-center gap-2 text-zinc-300">
            <div className="p-3 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-bold text-zinc-200">
                Arraste o arquivo Excel (.xlsx) ou CSV aqui, ou clique para selecionar
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                Estrutura recomendada: <strong>Caixa</strong>, <strong>Pedido</strong>, <strong>Itens</strong>, <strong>Data Captação</strong>, <strong>Cep entrega</strong> e <strong>Rota</strong>
              </p>
            </div>
          </div>
        </div>

        {importSuccess && (
          <div className="mt-3 p-3 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{importSuccess}</span>
          </div>
        )}

        {importError && (
          <div className="mt-3 p-3 rounded-lg bg-red-500/20 border border-red-500/40 text-red-300 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{importError}</span>
          </div>
        )}
      </div>

      {/* SECTION 2: STATS & ACTION CONTROLS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-zinc-400 block font-medium">Total de Caixas na Base</span>
            <span className="text-2xl font-bold font-mono text-zinc-100 mt-1 block">
              {(caixasBaseStats?.total || totalCaixasBase || 12056).toLocaleString('pt-BR')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
            <Database className="w-5 h-5 text-amber-400" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-zinc-400 block font-medium">Caixas Separadas (Lançadas)</span>
            <span className="text-2xl font-bold font-mono text-emerald-400 mt-1 block">
              {totalSeparadas.toLocaleString('pt-BR')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#18181b] border border-zinc-800 flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-zinc-400 block font-medium">Caixas Pendentes</span>
            <span className="text-2xl font-bold font-mono text-amber-400 mt-1 block">
              {totalPendentes.toLocaleString('pt-BR')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
            <Boxes className="w-5 h-5 text-amber-400" />
          </div>
        </div>
      </div>

      {/* SECTION 3: BASE TABLE */}
      <div className="bg-[#18181b] border border-zinc-800 rounded-xl shadow-xl overflow-hidden">
        {/* Header toolbar */}
        <div className="p-4 border-b border-zinc-800 bg-[#141416] flex flex-wrap items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por caixa, pedido, rota ou destino..."
              value={searchTerm}
              onChange={e => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-9 py-1.5 bg-[#101012] border border-zinc-700 rounded-lg text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500 transition-colors"
            />
            {isCaixasLoading && (
              <RefreshCw className="w-3.5 h-3.5 text-amber-400 animate-spin absolute right-3 top-2.5" />
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleOpenBatchGen}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-400 border border-sky-500/40 text-xs font-bold transition-colors cursor-pointer shadow-sm"
              title="Gerar centenas ou milhares de caixas em lote sem limite"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Gerar Lote de Caixas</span>
            </button>

            <button
              onClick={handleOpenAdd}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer shadow-md shadow-amber-500/20"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Caixa Manual</span>
            </button>

            <button
              onClick={() => {
                const searchParam = searchTerm ? `&search=${encodeURIComponent(searchTerm)}` : '';
                window.location.href = `/api/caixas_base_export?format=xlsx${searchParam}`;
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition-colors cursor-pointer"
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
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar Base Geral completa para CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            {(totalCaixasBase || 12056) > 0 && (
              <button
                onClick={() => setIsClearModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-semibold transition-colors cursor-pointer"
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
              <tr className="border-b border-zinc-800 bg-[#121214] text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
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
            <tbody className="divide-y divide-zinc-800/60">
              {displayedCaixas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-zinc-500">
                    <Database className="w-8 h-8 mx-auto text-zinc-600 mb-2" />
                    <p className="font-semibold text-zinc-400">
                      {isCaixasLoading ? 'Carregando caixas...' : 'Nenhuma caixa encontrada na Base Geral'}
                    </p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {searchTerm ? 'Tente buscar por outro termo ou limpe o campo de busca.' : 'Importe uma planilha (.xlsx/.csv) acima ou clique em "Nova Caixa Manual".'}
                    </p>
                  </td>
                </tr>
              ) : (
                displayedCaixas.map(c => {
                  const isSeparada = launchedBoxesSet.has((c?.caixa || '').trim().toUpperCase());
                  return (
                    <tr key={c.id} className="hover:bg-zinc-800/40 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-amber-400">
                        {c.caixa}
                      </td>

                      <td className="py-2.5 px-4 font-mono text-zinc-200">
                        {c.pedido}
                      </td>

                      <td className="py-2.5 px-4 text-center font-mono font-extrabold text-zinc-100">
                        <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-750">
                          {c.itens}
                        </span>
                      </td>

                      <td className="py-2.5 px-4 text-zinc-400 font-mono text-[11px]">
                        {formatDateTimeSP(c.data_captacao)}
                      </td>

                      <td className="py-2.5 px-4 font-mono text-xs text-zinc-300">
                        {c.cep_entrega ? (
                          <span className="px-2 py-0.5 rounded bg-zinc-900 text-amber-300/90 border border-zinc-700">
                            {c.cep_entrega}
                          </span>
                        ) : (
                          <span className="text-zinc-600">-</span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 font-mono text-xs text-zinc-300">
                        {c.rota ? (
                          <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                            {c.rota}
                          </span>
                        ) : (
                          <span className="text-zinc-600">-</span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 text-center">
                        {isSeparada ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Separada
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 inline-flex items-center gap-1">
                            <Boxes className="w-3 h-3" />
                            Pendente
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEdit(c)}
                          className="p-1.5 text-zinc-400 hover:text-amber-400 hover:bg-zinc-800 rounded mr-1 transition-colors cursor-pointer"
                          title="Editar Caixa"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setCaixaToDelete(c)}
                          className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-zinc-800 rounded transition-colors cursor-pointer"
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

        {/* Footer with Pagination Controls */}
        <div className="px-4 py-3 border-t border-zinc-800 bg-[#141416] flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-zinc-300">
              {serverTotal === 0 ? (
                'Nenhuma caixa encontrada'
              ) : (
                <>
                  Exibindo{' '}
                  <strong className="text-zinc-100 font-semibold font-mono">
                    {pageSize > 0 ? (safeCurrentPage - 1) * pageSize + 1 : 1}
                  </strong>{' '}
                  até{' '}
                  <strong className="text-zinc-100 font-semibold font-mono">
                    {pageSize > 0 ? Math.min(safeCurrentPage * pageSize, serverTotal) : serverTotal}
                  </strong>{' '}
                  de{' '}
                  <strong className="text-zinc-100 font-semibold font-mono">
                    {serverTotal.toLocaleString('pt-BR')}
                  </strong>{' '}
                  caixas{' '}
                  {serverTotal !== (totalCaixasBase || 12056) && (
                    <span className="text-zinc-500">
                      (filtrado de {(totalCaixasBase || 12056).toLocaleString('pt-BR')})
                    </span>
                  )}
                </>
              )}
            </span>

            {/* Page Size Selector */}
            <div className="flex items-center gap-2 border-l border-zinc-800 pl-3">
              <span className="text-zinc-500 font-medium">Por pág:</span>
              <select
                value={pageSize}
                onChange={e => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-[#101012] border border-zinc-700 rounded px-2.5 py-1 text-xs text-zinc-200 font-medium focus:outline-none focus:border-amber-500 cursor-pointer shadow-sm"
              >
                <option value={50}>50 por página</option>
                <option value={100}>100 por página</option>
                <option value={500}>500 por página</option>
                <option value={1000}>1000 por página</option>
              </select>
            </div>
          </div>

          {/* Navigation controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Page indicator */}
            <span className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 font-mono text-xs text-zinc-300 mr-1">
              Página <strong className="text-amber-400 font-bold">{safeCurrentPage}</strong> de{' '}
              <strong className="text-zinc-200 font-bold">{totalPages}</strong>
            </span>

            {/* First Page */}
            <button
              onClick={() => setCurrentPage(1)}
              disabled={safeCurrentPage === 1}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200 transition-colors cursor-pointer text-xs font-semibold"
              title="Primeira Página (1)"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Primeira</span>
            </button>

            {/* Previous Page */}
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={safeCurrentPage === 1}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200 transition-colors cursor-pointer text-xs font-semibold"
              title="Página Anterior"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Anterior</span>
            </button>

            {/* Quick Page Number Buttons */}
            {totalPages > 1 && (
              <div className="hidden md:flex items-center gap-1">
                {generatePageNumbers(safeCurrentPage, totalPages).map((p, idx) => {
                  if (p === '...') {
                    return <span key={`dots-${idx}`} className="px-1 text-zinc-600 font-mono text-xs">...</span>;
                  }
                  const pageNum = Number(p);
                  const isActive = pageNum === safeCurrentPage;
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`min-w-7 h-7 px-1.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-amber-500 text-zinc-950 font-bold shadow-sm'
                          : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300'
                      }`}
                      title={`Ir para a página ${pageNum}`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Next Page */}
            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={safeCurrentPage === totalPages}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200 transition-colors cursor-pointer text-xs font-semibold"
              title="Próxima Página"
            >
              <span className="hidden sm:inline">Próxima</span>
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Last Page */}
            <button
              onClick={() => setCurrentPage(totalPages)}
              disabled={safeCurrentPage === totalPages}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200 transition-colors cursor-pointer text-xs font-semibold"
              title={`Última Página (${totalPages})`}
            >
              <span className="hidden sm:inline">Última</span>
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>

            {/* Jump to specific page */}
            {totalPages > 1 && (
              <div className="flex items-center gap-1 ml-1.5 pl-2 border-l border-zinc-800">
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  placeholder="Pág."
                  value={pageJumpInput}
                  onChange={e => setPageJumpInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const p = parseInt(pageJumpInput, 10);
                      if (!isNaN(p) && p >= 1 && p <= totalPages) {
                        setCurrentPage(p);
                        setPageJumpInput('');
                      }
                    }
                  }}
                  className="w-14 px-1.5 py-1 text-center text-xs font-mono bg-[#101012] border border-zinc-700 rounded text-zinc-200 focus:outline-none focus:border-amber-500"
                  title={`Digite o número da página (1 a ${totalPages}) e clique em Ir`}
                />
                <button
                  type="button"
                  onClick={() => {
                    const p = parseInt(pageJumpInput, 10);
                    if (!isNaN(p) && p >= 1 && p <= totalPages) {
                      setCurrentPage(p);
                      setPageJumpInput('');
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Ir
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* IMPORT PREVIEW MODAL */}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[#18181b] border border-zinc-700 rounded-xl w-full max-w-5xl shadow-2xl p-6 text-zinc-100 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  Pré-visualização e Mapeamento da Base Geral
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Verifique as colunas detectadas automaticamente (Caixa, Pedido, Itens, Nome, Data Captação, Cep entrega, Rota).
                </p>
              </div>
              <button
                onClick={() => setPreviewData(null)}
                className="p-1 text-zinc-400 hover:text-zinc-200 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mapped summary badges */}
            <div className="grid grid-cols-3 gap-3 my-4">
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
                <span className="block text-[10px] uppercase font-bold text-emerald-400">Novas Caixas</span>
                <strong className="text-xl font-mono">{previewData.summary.novas}</strong> caixas
              </div>

              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                <span className="block text-[10px] uppercase font-bold text-amber-400">Caixas a Atualizar</span>
                <strong className="text-xl font-mono">{previewData.summary.atualizar}</strong> caixas
              </div>

              <div className="p-3 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs">
                <span className="block text-[10px] uppercase font-bold text-zinc-400">Total Detectado</span>
                <strong className="text-xl font-mono">{previewData.summary.total}</strong> linhas
              </div>
            </div>

            {/* Preview table (first 50 rows) */}
            <div className="flex-1 overflow-y-auto border border-zinc-800 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#121214] border-b border-zinc-800 text-zinc-400 font-semibold">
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
                <tbody className="divide-y divide-zinc-800/60">
                  {previewData.rows.slice(0, 50).map((row, idx) => (
                    <tr key={idx} className="hover:bg-zinc-800/30">
                      <td className="p-2.5">
                        {row.status === 'novo' ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            Inserir
                          </span>
                        ) : row.status === 'atualizar' ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            Atualizar
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/20 text-red-300 border border-red-500/30">
                            Inválido
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-mono font-bold text-amber-400">{row.caixa}</td>
                      <td className="p-2.5 font-mono text-zinc-200">{row.pedido}</td>
                      <td className="p-2.5 text-center font-mono font-bold text-zinc-100">{row.itens}</td>
                      <td className="p-2.5 font-mono text-zinc-400">{row.data_captacao ? formatDateTimeSP(row.data_captacao) : '-'}</td>
                      <td className="p-2.5 font-mono text-amber-300/90">{row.cep_entrega || '-'}</td>
                      <td className="p-2.5 font-mono text-zinc-300">{row.rota || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {previewData.rows.length > 50 && (
              <p className="text-[11px] text-zinc-500 mt-2 text-center">
                Exibindo as primeiras 50 linhas de {previewData.rows.length} no total.
              </p>
            )}

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-zinc-800 mt-3">
              <button
                onClick={() => setPreviewData(null)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmImport}
                disabled={importing}
                className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-lg shadow-amber-500/20 disabled:opacity-50 transition-colors cursor-pointer"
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
          <div className="bg-[#18181b] border border-zinc-700 rounded-xl w-full max-w-md shadow-2xl p-6 text-zinc-100">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800 mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Boxes className="w-4 h-4 text-amber-400" />
                {editingCaixa ? `Editar Caixa ${editingCaixa.caixa}` : 'Cadastrar Nova Caixa na Base'}
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 text-zinc-400 hover:text-zinc-200 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBox} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Código da Caixa (Chave Única) *
                </label>
                <input
                  type="text"
                  required
                  value={formCaixa}
                  onChange={e => setFormCaixa(e.target.value.toUpperCase())}
                  placeholder="ex: CX-200100"
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 uppercase focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Número do Pedido *
                </label>
                <input
                  type="text"
                  required
                  value={formPedido}
                  onChange={e => setFormPedido(e.target.value)}
                  placeholder="ex: PED-700300"
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Quantidade de Itens *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={formItens}
                  onChange={e => setFormItens(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Cep entrega
                </label>
                <input
                  type="text"
                  value={formCepEntrega}
                  onChange={e => setFormCepEntrega(e.target.value)}
                  placeholder="ex: 04571-010"
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Rota
                </label>
                <input
                  type="text"
                  value={formRota}
                  onChange={e => setFormRota(e.target.value)}
                  placeholder="ex: ROTA 01 - SP SUL"
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer"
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
          <div className="bg-[#18181b] border border-sky-500/40 rounded-xl w-full max-w-lg shadow-2xl p-6 text-zinc-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-sky-500/20 text-sky-400 border border-sky-500/30">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                    Gerador de Caixas em Lote
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold uppercase">Sem Limites</span>
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Gere centenas ou milhares de caixas sequenciais automaticamente
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsBatchGenModalOpen(false)}
                className="p-1 text-zinc-400 hover:text-zinc-200 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateBatchBoxes} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Prefixo da Caixa
                  </label>
                  <input
                    type="text"
                    required
                    value={batchGenPrefix}
                    onChange={e => setBatchGenPrefix(e.target.value.toUpperCase())}
                    placeholder="CX-"
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono font-bold text-amber-400 uppercase focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Número Inicial
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={batchGenStartNum}
                    onChange={e => setBatchGenStartNum(parseInt(e.target.value, 10) || 1)}
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1 flex items-center justify-between">
                  <span>Quantidade de Caixas a Gerar *</span>
                  <span className="text-[11px] text-sky-400 font-bold">Livre (1 a 10.000+)</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    required
                    value={batchGenQuantity}
                    onChange={e => setBatchGenQuantity(parseInt(e.target.value, 10) || 1)}
                    className="flex-1 px-3 py-2 bg-[#121214] border-2 border-sky-500/50 rounded-lg text-sm font-mono font-bold text-sky-300 focus:outline-none focus:border-sky-400"
                  />
                  <div className="flex gap-1">
                    {[50, 100, 250, 500, 1000].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setBatchGenQuantity(n)}
                        className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                          batchGenQuantity === n
                            ? 'bg-sky-600 text-white border-sky-500'
                            : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
                        }`}
                      >
                        +{n}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Exemplo de códigos que serão gerados: <strong className="text-amber-400 font-mono">{batchGenPrefix}{batchGenStartNum}</strong> até <strong className="text-amber-400 font-mono">{batchGenPrefix}{(batchGenStartNum || 1) + (batchGenQuantity || 1) - 1}</strong>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Prefixo do Pedido
                  </label>
                  <input
                    type="text"
                    required
                    value={batchGenPedidoPrefix}
                    onChange={e => setBatchGenPedidoPrefix(e.target.value.toUpperCase())}
                    placeholder="PED-"
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 uppercase focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Pedido Inicial
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={batchGenPedidoStartNum}
                    onChange={e => setBatchGenPedidoStartNum(parseInt(e.target.value, 10) || 500001)}
                    className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Quantidade de Itens por Caixa
                </label>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <label className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${batchGenItensMode === 'random' ? 'bg-sky-500/10 border-sky-500/50 text-sky-300' : 'bg-[#121214] border-zinc-800 text-zinc-400'}`}>
                    <input
                      type="radio"
                      name="itensMode"
                      checked={batchGenItensMode === 'random'}
                      onChange={() => setBatchGenItensMode('random')}
                      className="accent-sky-500"
                    />
                    <span>Aleatório entre faixa</span>
                  </label>
                  <label className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${batchGenItensMode === 'fixed' ? 'bg-sky-500/10 border-sky-500/50 text-sky-300' : 'bg-[#121214] border-zinc-800 text-zinc-400'}`}>
                    <input
                      type="radio"
                      name="itensMode"
                      checked={batchGenItensMode === 'fixed'}
                      onChange={() => setBatchGenItensMode('fixed')}
                      className="accent-sky-500"
                    />
                    <span>Quantidade Fixa</span>
                  </label>
                </div>

                {batchGenItensMode === 'random' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-0.5">Mínimo de Itens</label>
                      <input
                        type="number"
                        min="1"
                        value={batchGenItensMin}
                        onChange={e => setBatchGenItensMin(parseInt(e.target.value, 10) || 1)}
                        className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-0.5">Máximo de Itens</label>
                      <input
                        type="number"
                        min="1"
                        value={batchGenItensMax}
                        onChange={e => setBatchGenItensMax(parseInt(e.target.value, 10) || 50)}
                        className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-0.5">Itens por Caixa</label>
                    <input
                      type="number"
                      min="1"
                      value={batchGenItensFixed}
                      onChange={e => setBatchGenItensFixed(parseInt(e.target.value, 10) || 1)}
                      className="w-full px-3 py-1.5 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Rota / Região Padrão
                </label>
                <input
                  type="text"
                  value={batchGenRota}
                  onChange={e => setBatchGenRota(e.target.value)}
                  placeholder="ex: SP-CAPITAL-ZONA-SUL"
                  className="w-full px-3 py-2 bg-[#121214] border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setIsBatchGenModalOpen(false)}
                  disabled={isGeneratingBatch}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isGeneratingBatch}
                  className="px-5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 text-xs font-bold transition-colors cursor-pointer shadow-lg shadow-sky-500/20 flex items-center gap-1.5"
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
          <div className="bg-[#18181b] border border-red-500/30 rounded-xl w-full max-w-md shadow-2xl p-6 text-zinc-100">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-zinc-100">
                  Excluir Caixa da Base Geral?
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Deseja remover a caixa <strong className="text-amber-400 font-mono">{caixaToDelete.caixa}</strong> (Pedido: {caixaToDelete.pedido})?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCaixaToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBox}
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
          <div className="bg-[#18181b] border border-red-500/40 rounded-xl w-full max-w-md shadow-2xl p-6 text-zinc-100">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-red-400">
                  Limpar Toda a Base Geral?
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Esta ação removerá todas as <strong>{(caixasBaseStats?.total || totalCaixasBase || 12056).toLocaleString('pt-BR')}</strong> caixas cadastradas na Base Geral.
                  Lançamentos de produtividade já realizados nos separadores <strong>não serão apagados</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsClearModalOpen(false)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmClearBase}
                disabled={isDeleting}
                className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-600/20 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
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
