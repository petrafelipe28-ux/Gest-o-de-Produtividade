import React, { useState, useRef } from 'react';
import { useApp } from '../context/AppContext';
import {
  Users,
  UserPlus,
  Search,
  FileSpreadsheet,
  Download,
  Upload,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileUp,
  ArrowRight,
  Info,
  RefreshCw,
  X,
  AlertCircle
} from 'lucide-react';
import { Separador, ImportSeparadorPreviewRow } from '../types';
import { formatDateSP, formatRelativeSP } from '../utils/dateUtils';
import { exportSeparadores, downloadSampleSeparadoresTemplate } from '../utils/exportUtils';
import { parseSeparadoresFile } from '../utils/importParser';

export const SeparadoresView: React.FC = () => {
  const { separadores, addSeparador, updateSeparador, deleteSeparador, importSeparadores } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'ativos' | 'inativos'>('todos');

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSep, setEditingSep] = useState<Separador | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [activeInput, setActiveInput] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);

  // In-app Delete Confirmation Modal State
  const [sepToDelete, setSepToDelete] = useState<Separador | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<ImportSeparadorPreviewRow[]>([]);
  const [importSummary, setImportSummary] = useState<{
    total: number;
    novos: number;
    atualizados: number;
    semMudanca: number;
    invalidos: number;
  } | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'todos' | 'alteracoes' | 'novos' | 'atualizar'>('alteracoes');
  const [isImporting, setIsImporting] = useState(false);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleOpenAdd = () => {
    setEditingSep(null);
    setNameInput('');
    setActiveInput(true);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (sep: Separador) => {
    setEditingSep(sep);
    setNameInput(sep.nome);
    setActiveInput(sep.ativo);
    setIsModalOpen(true);
  };

  const handleToggleStatus = async (sep: Separador) => {
    try {
      await updateSeparador(sep.id, { ativo: !sep.ativo });
      setFeedback({
        message: `Status de ${sep.nome} alterado para ${!sep.ativo ? 'Ativo' : 'Inativo'}`,
        type: 'success'
      });
      setTimeout(() => setFeedback(null), 3000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao alterar status do separador',
        type: 'error'
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || submitting) return;

    const cleanName = nameInput.trim();
    if (!cleanName) return;

    // Verificação de duplicidade no frontend antes do envio
    const duplicate = separadores.find(s => s.nome.toLowerCase().trim() === cleanName.toLowerCase());
    if (duplicate && (!editingSep || duplicate.id !== editingSep.id)) {
      setFeedback({
        message: `O colaborador "${cleanName}" já está cadastrado no sistema.`,
        type: 'error'
      });
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      if (editingSep) {
        await updateSeparador(editingSep.id, {
          nome: cleanName,
          ativo: activeInput
        });
        setFeedback({
          message: `Colaborador "${cleanName}" atualizado com sucesso!`,
          type: 'success'
        });
      } else {
        await addSeparador(cleanName);
        setFeedback({
          message: `Colaborador "${cleanName}" cadastrado com sucesso!`,
          type: 'success'
        });
      }
      setIsModalOpen(false);
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao salvar colaborador',
        type: 'error'
      });
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleRequestDelete = (sep: Separador) => {
    setSepToDelete(sep);
  };

  const handleConfirmDelete = async () => {
    if (!sepToDelete) return;
    setDeleting(true);
    try {
      await deleteSeparador(sepToDelete.id);
      setFeedback({
        message: `Colaborador "${sepToDelete.nome}" removido com sucesso!`,
        type: 'success'
      });
      setSepToDelete(null);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao excluir colaborador',
        type: 'error'
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleInactivateInstead = async () => {
    if (!sepToDelete) return;
    setDeleting(true);
    try {
      await updateSeparador(sepToDelete.id, { ativo: false });
      setFeedback({
        message: `Colaborador "${sepToDelete.nome}" agora está inativo!`,
        type: 'success'
      });
      setSepToDelete(null);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      setFeedback({
        message: err.message || 'Erro ao inativar colaborador',
        type: 'error'
      });
    } finally {
      setDeleting(false);
    }
  };

  // Import Handlers
  const handleOpenImport = () => {
    setImportFile(null);
    setParsedRows([]);
    setImportSummary(null);
    setImportError(null);
    setImportSuccessMsg(null);
    setPreviewFilter('alteracoes');
    setIsImportModalOpen(true);
  };

  const handleFileSelect = async (file: File) => {
    setImportFile(file);
    setIsParsing(true);
    setImportError(null);
    setImportSuccessMsg(null);

    try {
      const result = await parseSeparadoresFile(file, separadores);
      setParsedRows(result.rows);
      setImportSummary(result.summary);

      // Default filter to changes if there are changes or new rows, otherwise show all
      if (result.summary.atualizados > 0 || result.summary.novos > 0) {
        setPreviewFilter('alteracoes');
      } else {
        setPreviewFilter('todos');
      }
    } catch (err: any) {
      setImportError(err.message || 'Erro ao processar o arquivo. Verifique o formato e tente novamente.');
      setParsedRows([]);
      setImportSummary(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleExecuteImport = async () => {
    if (!parsedRows || parsedRows.length === 0) return;
    
    // Filter out invalid rows
    const validRows = parsedRows.filter(r => r.status !== 'invalido');
    if (validRows.length === 0) {
      setImportError('Nenhuma linha válida para importar.');
      return;
    }

    setIsImporting(true);
    setImportError(null);
    try {
      const payload = validRows.map(r => ({
        id: r.id,
        nome: r.nome,
        ativo: r.ativo
      }));

      const res = await importSeparadores(payload);
      setImportSuccessMsg(`Importação concluída com sucesso! ${res.inserted} novos colaboradores cadastrados e ${res.updated} atualizados.`);
      setTimeout(() => {
        setIsImportModalOpen(false);
      }, 1800);
    } catch (err: any) {
      setImportError(err.message || 'Erro ao importar dados');
    } finally {
      setIsImporting(false);
    }
  };

  const filtered = separadores.filter(s => {
    if (statusFilter === 'ativos' && !s.ativo) return false;
    if (statusFilter === 'inativos' && s.ativo) return false;
    if (searchTerm) {
      const term = searchTerm.toLowerCase().trim();
      const matchNome = (s.nome || '').toLowerCase().includes(term);
      const matchId = s.id ? String(s.id).toLowerCase().includes(term) : false;
      return matchNome || matchId;
    }
    return true;
  });

  const filteredPreviewRows = parsedRows.filter(row => {
    if (previewFilter === 'alteracoes') return row.status === 'novo' || row.status === 'atualizar';
    if (previewFilter === 'novos') return row.status === 'novo';
    if (previewFilter === 'atualizar') return row.status === 'atualizar';
    return true;
  });

  const totalAtivos = separadores.filter(s => s.ativo).length;
  const totalInativos = separadores.filter(s => !s.ativo).length;

  return (
    <div className="space-y-6">
      {/* FEEDBACK BANNER */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between shadow-lg animate-in fade-in slide-in-from-top-2 duration-200 ${
            feedback.type === 'success'
              ? 'bg-[#2D8A66]/20 border-[#2D8A66]/40 text-[#2D8A66]'
              : 'bg-[#9E3B4D]/20 border-[#9E3B4D]/40 text-[#9E3B4D]'
          }`}
        >
          <div className="flex items-center gap-3">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-[#2D8A66] shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-[#9E3B4D] shrink-0" />
            )}
            <span className="text-sm font-medium">{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="p-1 hover:bg-black/20 rounded-[4px] text-xs opacity-75 hover:opacity-100 transition-opacity"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION 1: HEADER & STATS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-[#D4C3B3] block font-medium">Total de Colaboradores</span>
            <span className="text-2xl font-bold font-mono text-[#F7EFE5] mt-1 block">
              {separadores.length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 flex items-center justify-center">
            <Users className="w-5 h-5 text-[#E08B2B]" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-[#D4C3B3] block font-medium">Colaboradores Ativos</span>
            <span className="text-2xl font-bold font-mono text-[#2D8A66] mt-1 block">
              {totalAtivos}
            </span>
          </div>
          <div className="w-10 h-10 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5 text-[#2D8A66]" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-between shadow-sm">
          <div>
            <span className="text-xs text-[#D4C3B3] block font-medium">Inativos / Afastados</span>
            <span className="text-2xl font-bold font-mono text-[#D4C3B3]/60 mt-1 block">
              {totalInativos}
            </span>
          </div>
          <div className="w-10 h-10 rounded-[6px] bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] flex items-center justify-center">
            <XCircle className="w-5 h-5 text-[#D4C3B3]/60" />
          </div>
        </div>
      </div>

      {/* SECTION 2: MANAGEMENT TABLE */}
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-xl shadow-xl overflow-hidden">
        {/* Controls Toolbar */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex flex-wrap items-center justify-between gap-3">
          {/* Left search and status filters */}
          <div className="flex flex-wrap items-center gap-3 flex-1 max-w-xl">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#D4C3B3] absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Buscar colaborador por nome ou ID..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] rounded-[6px] text-xs text-[#F7EFE5] placeholder-[#D4C3B3]/60 focus:outline-none focus:border-[#E08B2B] transition-colors"
              />
            </div>

            <div className="flex items-center gap-1 bg-[#1A0E1A] p-1 rounded-[6px] border border-[rgba(230,215,195,0.15)] text-xs">
              <button
                onClick={() => setStatusFilter('todos')}
                className={`px-2.5 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer ${
                  statusFilter === 'todos' ? 'bg-[#E08B2B] text-[#140C14] font-bold shadow-sm' : 'text-[#D4C3B3] hover:text-[#F7EFE5]'
                }`}
              >
                Todos ({separadores.length})
              </button>
              <button
                onClick={() => setStatusFilter('ativos')}
                className={`px-2.5 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer ${
                  statusFilter === 'ativos' ? 'bg-[#E08B2B] text-[#140C14] font-bold shadow-sm' : 'text-[#D4C3B3] hover:text-[#F7EFE5]'
                }`}
              >
                Ativos ({totalAtivos})
              </button>
              <button
                onClick={() => setStatusFilter('inativos')}
                className={`px-2.5 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer ${
                  statusFilter === 'inativos' ? 'bg-[#E08B2B] text-[#140C14] font-bold shadow-sm' : 'text-[#D4C3B3] hover:text-[#F7EFE5]'
                }`}
              >
                Inativos ({totalInativos})
              </button>
            </div>
          </div>

          {/* Right Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleOpenAdd}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold transition-colors shadow-md shadow-[#E08B2B]/20 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Novo Colaborador</span>
            </button>

            {/* Import Button */}
            <button
              onClick={handleOpenImport}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#E08B2B] border border-[#E08B2B]/40 text-xs font-semibold transition-colors cursor-pointer"
              title="Importar planilha modificada com lista de colaboradores (Excel ou CSV)"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importar Planilha</span>
            </button>

            {/* Export Buttons */}
            <button
              onClick={() => exportSeparadores(filtered, 'xlsx')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#2D8A66] border border-[#2D8A66]/40 text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar Separadores para Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Exportar (.xlsx)</span>
            </button>

            <button
              onClick={() => exportSeparadores(filtered, 'csv')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-xs font-semibold transition-colors cursor-pointer"
              title="Exportar Separadores para CSV"
            >
              <Download className="w-3.5 h-3.5 text-[#D4C3B3]" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Informative helper banner for modified re-import flow */}
        <div className="px-4 py-2.5 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] flex items-center justify-between text-[11px] text-[#D4C3B3]">
          <div className="flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-[#E08B2B] shrink-0" />
            <span>
              <strong className="text-[#F7EFE5]">Fluxo de Edição em Lote:</strong> Exporte a lista atual em Excel (.xlsx), altere os nomes ou status das linhas no seu editor e importe de volta pelo botão <strong>"Importar Planilha"</strong>.
            </span>
          </div>
          <button
            onClick={() => downloadSampleSeparadoresTemplate('xlsx')}
            className="text-[#E08B2B] hover:underline flex items-center gap-1 shrink-0 ml-3 font-semibold cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>Baixar Modelo Vazio</span>
          </button>
        </div>

        {/* Table */}
        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 shadow-sm">
              <tr className="border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] text-[#D4C3B3] font-semibold uppercase tracking-wider text-[11px] backdrop-blur-md">
                <th className="py-3 px-4">#</th>
                <th className="py-3 px-4">Nome do Colaborador</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Total Caixas</th>
                <th className="py-3 px-4 text-right">Total Itens</th>
                <th className="py-3 px-4 text-right">Total Pedidos</th>
                <th className="py-3 px-4">Último Lançamento</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(230,215,195,0.08)]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#D4C3B3]">
                    <Users className="w-8 h-8 mx-auto text-[#D4C3B3]/40 mb-2" />
                    <p className="font-semibold text-[#F7EFE5]">Nenhum separador encontrado</p>
                  </td>
                </tr>
              ) : (
                filtered.map((sep: any, index) => (
                  <tr key={sep.id} className="hover:bg-[#2C1A2C] transition-colors">
                    <td className="py-3 px-4 font-mono text-[#D4C3B3]/60 text-[11px]">
                      {index + 1}
                    </td>

                    <td className="py-3 px-4">
                      <span className="font-semibold text-[#F7EFE5]">{sep.nome}</span>
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleToggleStatus(sep)}
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                          sep.ativo
                            ? 'bg-[#2D8A66]/20 text-[#2D8A66] border-[#2D8A66]/40 hover:bg-[#2D8A66]/30'
                            : 'bg-[#2C1A2C] text-[#D4C3B3]/60 border-[rgba(230,215,195,0.15)] hover:bg-[#382238]'
                        }`}
                        title="Clique para ativar/desativar"
                      >
                        {sep.ativo ? 'Ativo' : 'Inativo'}
                      </button>
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-bold text-[#F7EFE5]">
                      {sep.total_caixas ?? '-'}
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-bold text-[#2D8A66]">
                      {sep.total_itens ?? '-'}
                    </td>

                    <td className="py-3 px-4 text-right font-mono text-[#F7EFE5]">
                      {sep.total_pedidos ?? '-'}
                    </td>

                    <td className="py-3 px-4 text-[#D4C3B3] font-mono text-[11px]">
                      {sep.ultimo_lancamento ? formatRelativeSP(sep.ultimo_lancamento) : 'Sem registros'}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => handleOpenEdit(sep)}
                        className="p-1.5 text-[#D4C3B3] hover:text-[#E08B2B] hover:bg-[#2C1A2C] rounded-[4px] mr-1 transition-colors cursor-pointer"
                        title="Renomear ou Editar"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleRequestDelete(sep)}
                        className="p-1.5 text-[#D4C3B3] hover:text-[#9E3B4D] hover:bg-[#2C1A2C] rounded-[4px] transition-colors cursor-pointer"
                        title="Remover Colaborador"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between text-xs text-[#D4C3B3]">
          <span>
            Exibindo <strong className="text-[#F7EFE5]">{filtered.length}</strong> de{' '}
            <strong className="text-[#F7EFE5]">{separadores.length}</strong> colaboradores cadastrados
          </span>
          <span className="text-[11px] text-[#D4C3B3]/60">
            Apenas colaboradores ativos são listados na tela de lançamentos
          </span>
        </div>
      </div>

      {/* MODAL 1: ADD / EDIT SINGLE */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5]">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.15)] mb-4">
              <h3 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#E08B2B]" />
                {editingSep ? 'Renomear / Editar Colaborador' : 'Novo Separador de Pedidos'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-[#D4C3B3] hover:text-[#F7EFE5] rounded cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#F7EFE5] mb-1.5">
                  Nome Completo do Colaborador *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={nameInput}
                  onChange={e => setNameInput(e.target.value)}
                  placeholder="ex: Carlos Eduardo Silva"
                  className="w-full px-3 py-2 bg-[#1A0E1A] border border-[rgba(230,215,195,0.25)] rounded-[6px] text-sm font-semibold text-white placeholder:text-[#A8988B] focus:outline-none focus:border-[#E08B2B] transition-colors"
                />
              </div>

              {editingSep && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="activeToggle"
                    checked={activeInput}
                    onChange={e => setActiveInput(e.target.checked)}
                    className="rounded-[4px] border-[rgba(230,215,195,0.3)] text-[#E08B2B] focus:ring-[#E08B2B] bg-[#1A0E1A]"
                  />
                  <label htmlFor="activeToggle" className="text-xs text-[#D4C3B3] cursor-pointer select-none">
                    Colaborador Ativo na Operação (aparece na lista de lançamentos)
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[rgba(230,215,195,0.15)]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting || !nameInput.trim()}
                  className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold shadow-md shadow-[#E08B2B]/20 disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <span>Salvar Colaborador</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: BATCH IMPORT & RE-IMPORT COLLABORATORS */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-xl w-full max-w-4xl shadow-2xl overflow-hidden text-[#F7EFE5] flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 text-[#E08B2B] flex items-center justify-center font-bold">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#F7EFE5]">Importar / Atualizar Colaboradores</h2>
                  <p className="text-xs text-[#D4C3B3]">Importe sua planilha com alterações de nomes, status ou novos cadastros</p>
                </div>
              </div>
              <button
                onClick={() => setIsImportModalOpen(false)}
                className="p-1 rounded-[6px] text-[#D4C3B3] hover:text-[#F7EFE5] hover:bg-[#2C1A2C] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Alert / Instructions */}
              <div className="p-4 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-xs text-[#D4C3B3] space-y-2">
                <div className="flex items-center gap-2 text-[#E08B2B] font-semibold text-xs">
                  <Info className="w-4 h-4" />
                  <span>Como funciona a importação e atualização:</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-[#D4C3B3] pl-1 leading-relaxed text-[11.5px]">
                  <li>
                    <strong>Atualizar Colaboradores Existentes:</strong> Mantenha a coluna <code className="text-[#E08B2B] px-1.5 py-0.5 bg-[#2C1A2C] rounded-[4px]">ID</code> ou o nome original. Se você mudar o nome ou o status (Ativo/Inativo), o sistema aplicará as modificações automaticamente.
                  </li>
                  <li>
                    <strong>Cadastrar Novos Colaboradores:</strong> Adicione novas linhas com o nome do colaborador (a coluna ID pode ficar em branco para novos).
                  </li>
                  <li>
                    <strong>Formatos Suportados:</strong> Planilhas do Excel (<code className="text-[#2D8A66] font-mono font-semibold">.xlsx</code>, <code className="text-[#2D8A66] font-mono font-semibold">.xls</code>) ou arquivos <code className="text-[#E08B2B] font-mono font-semibold">.csv</code>.
                  </li>
                </ul>
              </div>

              {/* Upload Drop Zone */}
              <div
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
                  importFile
                    ? 'border-[#E08B2B]/60 bg-[#E08B2B]/10'
                    : 'border-[rgba(230,215,195,0.2)] hover:border-[#E08B2B]/60 bg-[#1A0E1A] hover:bg-[#1D101D]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      handleFileSelect(e.target.files[0]);
                    }
                  }}
                />

                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="w-12 h-12 rounded-full bg-[#2C1A2C] border border-[rgba(230,215,195,0.2)] flex items-center justify-center text-[#F7EFE5]">
                    {isParsing ? (
                      <RefreshCw className="w-6 h-6 animate-spin text-[#E08B2B]" />
                    ) : importFile ? (
                      <FileSpreadsheet className="w-6 h-6 text-[#E08B2B]" />
                    ) : (
                      <FileUp className="w-6 h-6 text-[#E08B2B]" />
                    )}
                  </div>

                  <div>
                    <p className="text-sm font-semibold text-[#F7EFE5]">
                      {importFile ? importFile.name : 'Clique para selecionar ou arraste o arquivo aqui'}
                    </p>
                    <p className="text-xs text-[#D4C3B3] mt-0.5">
                      {importFile
                        ? `${(importFile.size / 1024).toFixed(1)} KB • Clique para escolher outro arquivo`
                        : 'Suporta arquivos .XLSX, .XLS ou .CSV'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Error Box */}
              {importError && (
                <div className="p-3.5 rounded-[6px] bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] text-xs flex items-center gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {/* Success Box */}
              {importSuccessMsg && (
                <div className="p-3.5 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 text-[#2D8A66] text-xs flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{importSuccessMsg}</span>
                </div>
              )}

              {/* Summary Stats after parsing */}
              {importSummary && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-center">
                      <span className="text-[11px] text-[#D4C3B3] block">Total no Arquivo</span>
                      <span className="text-lg font-bold font-mono text-[#F7EFE5]">{importSummary.total}</span>
                    </div>

                    <div className="p-3 rounded-[6px] bg-[#2D8A66]/20 border border-[#2D8A66]/40 text-center">
                      <span className="text-[11px] text-[#2D8A66] block font-medium">Novos a Cadastrar</span>
                      <span className="text-lg font-bold font-mono text-[#2D8A66]">+{importSummary.novos}</span>
                    </div>

                    <div className="p-3 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 text-center">
                      <span className="text-[11px] text-[#E08B2B] block font-medium">Modificações / Atualizações</span>
                      <span className="text-lg font-bold font-mono text-[#E08B2B]">{importSummary.atualizados}</span>
                    </div>

                    <div className="p-3 rounded-[6px] bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] text-center">
                      <span className="text-[11px] text-[#D4C3B3] block">Sem Alterações</span>
                      <span className="text-lg font-bold font-mono text-[#D4C3B3]">{importSummary.semMudanca}</span>
                    </div>
                  </div>

                  {/* Filter Preview Tabs */}
                  <div className="flex items-center justify-between gap-2 border-b border-[rgba(230,215,195,0.15)] pb-2">
                    <div className="flex items-center gap-1 text-xs">
                      <span className="text-[#D4C3B3] mr-2 font-medium">Pré-visualização:</span>
                      <button
                        onClick={() => setPreviewFilter('alteracoes')}
                        className={`px-2.5 py-1 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                          previewFilter === 'alteracoes'
                            ? 'bg-[#E08B2B] text-[#140C14] font-bold'
                            : 'bg-[#2C1A2C] text-[#D4C3B3] hover:text-[#F7EFE5]'
                        }`}
                      >
                        Apenas Alterações & Novos ({importSummary.atualizados + importSummary.novos})
                      </button>
                      <button
                        onClick={() => setPreviewFilter('todos')}
                        className={`px-2.5 py-1 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                          previewFilter === 'todos'
                            ? 'bg-[#E08B2B] text-[#140C14] font-bold'
                            : 'bg-[#2C1A2C] text-[#D4C3B3] hover:text-[#F7EFE5]'
                        }`}
                      >
                        Todas as Linhas ({parsedRows.length})
                      </button>
                      {importSummary.novos > 0 && (
                        <button
                          onClick={() => setPreviewFilter('novos')}
                          className={`px-2.5 py-1 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                            previewFilter === 'novos'
                              ? 'bg-[#2D8A66] text-[#140C14] font-bold'
                              : 'bg-[#2C1A2C] text-[#D4C3B3] hover:text-[#F7EFE5]'
                          }`}
                        >
                          Novos ({importSummary.novos})
                        </button>
                      )}
                      {importSummary.atualizados > 0 && (
                        <button
                          onClick={() => setPreviewFilter('atualizar')}
                          className={`px-2.5 py-1 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                            previewFilter === 'atualizar'
                              ? 'bg-[#E08B2B] text-[#140C14] font-bold'
                              : 'bg-[#2C1A2C] text-[#D4C3B3] hover:text-[#F7EFE5]'
                          }`}
                        >
                          Atualizações ({importSummary.atualizados})
                        </button>
                      )}
                    </div>
                    <span className="text-[11px] text-[#D4C3B3]/60">
                      Mostrando {filteredPreviewRows.length} linhas
                    </span>
                  </div>

                  {/* Preview Table */}
                  <div className="border border-[rgba(230,215,195,0.15)] rounded-[6px] overflow-hidden max-h-60 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 bg-[#1D101D] border-b border-[rgba(230,215,195,0.15)] text-[#D4C3B3] font-semibold text-[11px]">
                        <tr>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">ID</th>
                          <th className="py-2.5 px-3">Nome na Planilha</th>
                          <th className="py-2.5 px-3 text-center">Status / Operação</th>
                          <th className="py-2.5 px-3">Detalhes das Alterações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[rgba(230,215,195,0.08)] bg-[#231523]">
                        {filteredPreviewRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-[#D4C3B3]">
                              Nenhuma linha corresponde ao filtro selecionado.
                            </td>
                          </tr>
                        ) : (
                          filteredPreviewRows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-[#2C1A2C] transition-colors">
                              <td className="py-2.5 px-3">
                                {row.status === 'novo' ? (
                                  <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-bold bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/40">
                                    Novo
                                  </span>
                                ) : row.status === 'atualizar' ? (
                                  <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-bold bg-[#E08B2B]/20 text-[#E08B2B] border border-[#E08B2B]/40">
                                    Atualizar
                                  </span>
                                ) : row.status === 'sem_mudanca' ? (
                                  <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-medium bg-[#2C1A2C] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]">
                                    Sem alteração
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-[4px] text-[10px] font-bold bg-[#9E3B4D]/20 text-[#9E3B4D] border border-[#9E3B4D]/40">
                                    Inválido
                                  </span>
                                )}
                              </td>

                              <td className="py-2.5 px-3 font-mono text-[#D4C3B3] text-[11px]">
                                {row.id || '-'}
                              </td>

                              <td className="py-2.5 px-3 font-semibold text-[#F7EFE5]">
                                {row.nome}
                              </td>

                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded-[4px] text-[10px] font-semibold ${
                                    row.ativo
                                      ? 'bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/30'
                                      : 'bg-[#2C1A2C] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)]'
                                  }`}
                                >
                                  {row.ativo ? 'Ativo' : 'Inativo'}
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-[#D4C3B3] text-[11px]">
                                {row.mudancas && row.mudancas.length > 0 ? (
                                  <div className="space-y-0.5">
                                    {row.mudancas.map((m, mi) => (
                                      <div key={mi} className="flex items-center gap-1 text-[#E08B2B] font-mono text-[10.5px]">
                                        <ArrowRight className="w-3 h-3 text-[#E08B2B] shrink-0" />
                                        <span>{m}</span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-[#D4C3B3]/40 text-[11px]">—</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-t border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between">
              <button
                type="button"
                onClick={() => downloadSampleSeparadoresTemplate('xlsx')}
                className="text-xs text-[#E08B2B] hover:underline flex items-center gap-1.5 transition-colors cursor-pointer font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar Modelo Exemplo (.xlsx)</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-4 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold border border-[rgba(230,215,195,0.15)] transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleExecuteImport}
                  disabled={isImporting || !parsedRows || parsedRows.length === 0 || isParsing}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#C87A2A] text-[#140C14] text-xs font-bold shadow-md shadow-[#E08B2B]/20 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isImporting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Processando Importação...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        Importar e Aplicar Alterações ({parsedRows.filter(r => r.status !== 'invalido').length})
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: IN-APP DELETE CONFIRMATION MODAL */}
      {sepToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#231523] border border-[#9E3B4D]/40 rounded-xl w-full max-w-md shadow-2xl p-6 text-[#F7EFE5] animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-[6px] bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-[#F7EFE5]">
                  Excluir Colaborador?
                </h3>
                <p className="text-xs text-[#D4C3B3] mt-0.5">
                  Esta ação irá remover o cadastro de <strong className="text-[#F7EFE5]">{sepToDelete.nome}</strong>.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-[6px] bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] text-xs text-[#D4C3B3] space-y-2 mb-5">
              <div className="flex items-center justify-between">
                <span>Identificador:</span>
                <span className="font-mono text-[#F7EFE5] font-bold">{sepToDelete.id}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Status atual:</span>
                <span className={`px-2 py-0.5 rounded-[4px] text-[10px] font-bold ${sepToDelete.ativo ? 'bg-[#2D8A66]/20 text-[#2D8A66]' : 'bg-[#2C1A2C] text-[#D4C3B3]'}`}>
                  {sepToDelete.ativo ? 'Ativo' : 'Inativo'}
                </span>
              </div>
              <div className="text-[11px] text-[#E08B2B] pt-1 border-t border-[rgba(230,215,195,0.15)] flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Dica: Para manter o histórico de produtividade sem listá-lo nos novos lançamentos, você pode apenas <strong>Inativar</strong>.</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSepToDelete(null)}
                disabled={deleting}
                className="px-3.5 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#F7EFE5] text-xs font-semibold border border-[rgba(230,215,195,0.15)] transition-colors order-3 sm:order-1 cursor-pointer"
              >
                Cancelar
              </button>
              {sepToDelete.ativo && (
                <button
                  type="button"
                  onClick={handleInactivateInstead}
                  disabled={deleting}
                  className="px-3.5 py-2 rounded-[6px] bg-[#2C1A2C] hover:bg-[#382238] text-[#E08B2B] border border-[#E08B2B]/40 text-xs font-bold transition-colors order-2 cursor-pointer"
                >
                  Apenas Inativar
                </button>
              )}
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-[6px] bg-[#9E3B4D] hover:bg-[#882F40] text-white text-xs font-bold shadow-md shadow-[#9E3B4D]/30 disabled:opacity-50 transition-colors order-1 sm:order-3 cursor-pointer flex items-center justify-center gap-1.5"
              >
                {deleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir Definitivamente</span>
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
