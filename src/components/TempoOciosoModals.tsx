import React, { useState } from 'react';
import { TipoTempoOcioso, TempoOcioso, Separador } from '../types';
import {
  Clock,
  Coffee,
  Utensils,
  Play,
  CheckCircle2,
  Trash2,
  Edit2,
  Download,
  Plus,
  Timer,
  Activity,
  PackageSearch,
  Wrench,
  Users,
  HelpCircle,
  AlertTriangle,
  X,
  Lock,
  ShieldCheck
} from 'lucide-react';
import * as XLSX from 'xlsx';

const TIPOS_PAUSA: { tipo: TipoTempoOcioso; label: string; icon: any; color: string; bg: string; border: string; padraoMinutos?: number }[] = [
  { tipo: 'Almoço', label: 'Almoço / Refeição', icon: Utensils, color: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/30', padraoMinutos: 60 },
  { tipo: 'Café / Lanche', label: 'Café / Lanche (Pausa Rápida)', icon: Coffee, color: 'text-orange-400', bg: 'bg-orange-500/10', border: 'border-orange-500/30', padraoMinutos: 15 },
  { tipo: 'Banheiro / Higiene', label: 'Banheiro / Higiene', icon: Clock, color: 'text-blue-400', bg: 'bg-blue-500/10', border: 'border-blue-500/30', padraoMinutos: 10 },
  { tipo: 'Aguardando Abastecimento', label: 'Aguardando Abastecimento / Empilhadeira', icon: PackageSearch, color: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/30' },
  { tipo: 'Troca de Pallet / Limpeza', label: 'Troca de Pallet / Limpeza / Organização', icon: Activity, color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30' },
  { tipo: 'Manutenção / Equipamento', label: 'Manutenção / Coletor Quebrado', icon: Wrench, color: 'text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/30' },
  { tipo: 'Reunião / DDS / Treinamento', label: 'Reunião / DDS / Treinamento', icon: Users, color: 'text-sky-400', bg: 'bg-sky-500/10', border: 'border-sky-500/30' },
  { tipo: 'Ambulatório / Saúde', label: 'Ambulatório / Saúde', icon: Activity, color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/30' },
  { tipo: 'Outros', label: 'Outro Motivo', icon: HelpCircle, color: 'text-slate-400', bg: 'bg-slate-500/10', border: 'border-slate-500/30' }
];

interface TempoOciosoModalsProps {
  // Finalizar Modal
  finishingRecord: TempoOcioso | null;
  onCloseFinishing: () => void;
  onConfirmFinalizar: (id: string, horaFim?: string, obs?: string) => Promise<void>;

  // Delete Modal
  deletingRecord: TempoOcioso | null;
  onCloseDeleting: () => void;
  onConfirmDelete: (id: string) => Promise<void>;

  // Manual Modal
  showManualModal: boolean;
  onCloseManual: () => void;
  onSaveManual: (data: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    data: string;
    hora_inicio: string;
    hora_fim?: string;
    observacao?: string;
  }) => Promise<void>;

  // Edit Modal
  editingRecord: TempoOcioso | null;
  onCloseEditing: () => void;
  onSaveEdit: (id: string, updates: Partial<TempoOcioso>) => Promise<void>;

  activeSeparadores: Separador[];
}

const formatDurationPreview = (hIni?: string, hFim?: string) => {
  if (!hIni || !hFim) return null;
  try {
    const [h1, m1] = hIni.split(':').map(Number);
    const [h2, m2] = hFim.split(':').map(Number);
    if (isNaN(h1) || isNaN(m1) || isNaN(h2) || isNaN(m2)) return null;
    let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
    if (diff < 0) diff += 24 * 60;
    
    if (diff === 0) return '0 minutos';
    if (diff === 1) return '1 minuto';
    if (diff < 60) return `${diff} minutos`;
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    if (m === 0) return `${h}h (${diff} minutos)`;
    return `${h}h ${m}m (${diff} minutos)`;
  } catch {
    return null;
  }
};

export const TempoOciosoModals: React.FC<TempoOciosoModalsProps> = ({
  finishingRecord,
  onCloseFinishing,
  onConfirmFinalizar,
  deletingRecord,
  onCloseDeleting,
  onConfirmDelete,
  showManualModal,
  onCloseManual,
  onSaveManual,
  editingRecord,
  onCloseEditing,
  onSaveEdit,
  activeSeparadores
}) => {
  // Finishing State
  const [finishingObs, setFinishingObs] = useState('');
  const [finishingHora, setFinishingHora] = useState('');
  const [isFinishingSubmitting, setIsFinishingSubmitting] = useState(false);

  // Deleting State
  const [isDeletingSubmitting, setIsDeletingSubmitting] = useState(false);

  // Manual State
  const todayStr = new Date().toISOString().split('T')[0];
  const [manualData, setManualData] = useState({
    separador_id: '',
    tipo: 'Almoço' as TipoTempoOcioso,
    data: todayStr,
    hora_inicio: '12:00',
    hora_fim: '13:00',
    observacao: ''
  });
  const [isManualSubmitting, setIsManualSubmitting] = useState(false);

  // Edit State
  const [editData, setEditData] = useState<Partial<TempoOcioso>>({});
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);

  // Sync editData when editingRecord changes
  React.useEffect(() => {
    if (editingRecord) {
      setEditData({ ...editingRecord });
    }
  }, [editingRecord]);

  // Sync finishing time when opening modal
  React.useEffect(() => {
    if (finishingRecord) {
      const now = new Date();
      const h = String(now.getHours()).padStart(2, '0');
      const m = String(now.getMinutes()).padStart(2, '0');
      const s = String(now.getSeconds()).padStart(2, '0');
      setFinishingHora(`${h}:${m}:${s}`);
      setFinishingObs('');
    }
  }, [finishingRecord]);

  return (
    <>
      {/* 1. Modal: FINALIZAR PAUSA */}
      {finishingRecord && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#161c28] border border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm">Finalizar Pausa / Ociosidade</h3>
                  <p className="text-[11px] text-slate-400">Registrar retorno do colaborador</p>
                </div>
              </div>
              <button
                onClick={onCloseFinishing}
                className="text-slate-400 hover:text-slate-100 p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-[#0e121a] p-3 rounded-xl border border-slate-800 mb-4 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Colaborador:</span>
                <strong className="text-slate-100">{finishingRecord.separador_nome}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Tipo de Pausa:</span>
                <span className="font-semibold text-amber-400">{finishingRecord.tipo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Hora Início:</span>
                <span className="font-mono text-slate-200">{finishingRecord.hora_inicio}</span>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsFinishingSubmitting(true);
                try {
                  await onConfirmFinalizar(
                    finishingRecord.id,
                    finishingHora || undefined,
                    finishingObs.trim() || undefined
                  );
                  onCloseFinishing();
                } catch (err: any) {
                  alert(err.message || 'Erro ao finalizar');
                } finally {
                  setIsFinishingSubmitting(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-300 mb-1">Hora de Retorno / Fim</label>
                <input
                  type="time"
                  step="1"
                  value={finishingHora}
                  onChange={(e) => setFinishingHora(e.target.value)}
                  required
                  className="w-full bg-[#0d111a] border border-slate-700 focus:border-emerald-500 rounded-xl px-3 py-2 text-slate-100 font-mono text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Observação de Retorno (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Retorno normal, atraso justificado..."
                  value={finishingObs}
                  onChange={(e) => setFinishingObs(e.target.value)}
                  className="w-full bg-[#0d111a] border border-slate-700 focus:border-emerald-500 rounded-xl px-3 py-2 text-slate-100 text-xs"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseFinishing}
                  disabled={isFinishingSubmitting}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isFinishingSubmitting}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-500/20"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isFinishingSubmitting ? 'Finalizando...' : 'Confirmar Retorno'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Modal: EXCLUIR REGISTRO */}
      {deletingRecord && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#161c28] border border-rose-900/60 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-sm">Confirmar Exclusão</h3>
                <p className="text-xs text-slate-400">Esta ação removerá o registro de ociosidade.</p>
              </div>
            </div>

            <div className="bg-[#0e121a] p-3 rounded-xl border border-slate-800 mb-5 space-y-1 text-xs">
              <p className="text-slate-300">
                Colaborador: <strong className="text-slate-100">{deletingRecord.separador_nome}</strong>
              </p>
              <p className="text-slate-300">
                Tipo: <strong className="text-amber-400">{deletingRecord.tipo}</strong> ({deletingRecord.data})
              </p>
              <p className="text-slate-400">
                Horário: {deletingRecord.hora_inicio} → {deletingRecord.hora_fim || 'Em andamento'}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={onCloseDeleting}
                disabled={isDeletingSubmitting}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingSubmitting}
                onClick={async () => {
                  setIsDeletingSubmitting(true);
                  try {
                    await onConfirmDelete(deletingRecord.id);
                    onCloseDeleting();
                  } catch (err: any) {
                    alert(err.message || 'Erro ao excluir registro');
                  } finally {
                    setIsDeletingSubmitting(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-rose-600/20"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeletingSubmitting ? 'Excluindo...' : 'Excluir Definitivamente'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Modal: NOVO REGISTRO MANUAL */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#161c28] border border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <div>
                <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
                  <Plus className="w-5 h-5 text-amber-400" />
                  <span>Lançamento Manual de Ociosidade / Pausa</span>
                </h3>
                <div className="flex items-center gap-1.5 text-[10px] text-amber-400 mt-0.5">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Ação autorizada para administradores</span>
                </div>
              </div>
              <button
                onClick={onCloseManual}
                className="text-slate-400 hover:text-slate-100 p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!manualData.separador_id) {
                  alert('Selecione um colaborador.');
                  return;
                }
                setIsManualSubmitting(true);
                try {
                  await onSaveManual({
                    separador_id: manualData.separador_id,
                    tipo: manualData.tipo,
                    data: manualData.data,
                    hora_inicio: manualData.hora_inicio,
                    hora_fim: manualData.hora_fim || undefined,
                    observacao: manualData.observacao.trim() || undefined
                  });
                  onCloseManual();
                  setManualData({
                    separador_id: '',
                    tipo: 'Almoço',
                    data: todayStr,
                    hora_inicio: '12:00',
                    hora_fim: '13:00',
                    observacao: ''
                  });
                } catch (err: any) {
                  alert(err.message || 'Erro ao salvar registro manual');
                } finally {
                  setIsManualSubmitting(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-300 mb-1">Colaborador *</label>
                <select
                  value={manualData.separador_id}
                  onChange={(e) => setManualData({ ...manualData, separador_id: e.target.value })}
                  required
                  className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                >
                  <option value="">Selecione o Colaborador...</option>
                  {activeSeparadores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Data *</label>
                  <input
                    type="date"
                    value={manualData.data}
                    onChange={(e) => setManualData({ ...manualData, data: e.target.value })}
                    required
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Tipo de Pausa *</label>
                  <select
                    value={manualData.tipo}
                    onChange={(e) => setManualData({ ...manualData, tipo: e.target.value as TipoTempoOcioso })}
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                  >
                    {TIPOS_PAUSA.map((p) => (
                      <option key={p.tipo} value={p.tipo}>
                        {p.tipo}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Hora Início *</label>
                  <input
                    type="time"
                    step="1"
                    value={manualData.hora_inicio}
                    onChange={(e) => setManualData({ ...manualData, hora_inicio: e.target.value })}
                    required
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Hora Fim / Retorno</label>
                  <input
                    type="time"
                    step="1"
                    value={manualData.hora_fim}
                    onChange={(e) => setManualData({ ...manualData, hora_fim: e.target.value })}
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>
              </div>

              {manualData.hora_inicio && manualData.hora_fim && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 text-xs flex items-center justify-between text-amber-300 font-medium">
                  <span>Duração estimada:</span>
                  <span className="font-bold font-mono text-amber-400">
                    {formatDurationPreview(manualData.hora_inicio, manualData.hora_fim) || '—'}
                  </span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-300 mb-1">Observações</label>
                <input
                  type="text"
                  placeholder="Justificativa ou detalhes adicionais..."
                  value={manualData.observacao}
                  onChange={(e) => setManualData({ ...manualData, observacao: e.target.value })}
                  className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseManual}
                  disabled={isManualSubmitting}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isManualSubmitting}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                >
                  {isManualSubmitting ? 'Salvando...' : 'Salvar Registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Modal: EDITAR REGISTRO */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#161c28] border border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <div>
                <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
                  <Edit2 className="w-5 h-5 text-sky-400" />
                  <span>Editar Registro de Ociosidade</span>
                </h3>
                <div className="flex items-center gap-1.5 text-[10px] text-sky-400 mt-0.5">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Ação autorizada para administradores</span>
                </div>
              </div>
              <button
                onClick={onCloseEditing}
                className="text-slate-400 hover:text-slate-100 p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsEditSubmitting(true);
                try {
                  await onSaveEdit(editingRecord.id, {
                    separador_id: editData.separador_id,
                    tipo: editData.tipo,
                    data: editData.data,
                    hora_inicio: editData.hora_inicio,
                    hora_fim: editData.hora_fim || undefined,
                    status: editData.status,
                    observacao: editData.observacao
                  });
                  onCloseEditing();
                } catch (err: any) {
                  alert(err.message || 'Erro ao atualizar registro');
                } finally {
                  setIsEditSubmitting(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-300 mb-1">Colaborador</label>
                <select
                  value={editData.separador_id || ''}
                  onChange={(e) => setEditData({ ...editData, separador_id: e.target.value })}
                  required
                  className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                >
                  {activeSeparadores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Data</label>
                  <input
                    type="date"
                    value={editData.data || ''}
                    onChange={(e) => setEditData({ ...editData, data: e.target.value })}
                    required
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Motivo</label>
                  <select
                    value={editData.tipo || 'Almoço'}
                    onChange={(e) => setEditData({ ...editData, tipo: e.target.value as TipoTempoOcioso })}
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                  >
                    {TIPOS_PAUSA.map((p) => (
                      <option key={p.tipo} value={p.tipo}>
                        {p.tipo}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Hora Início</label>
                  <input
                    type="time"
                    step="1"
                    value={editData.hora_inicio || ''}
                    onChange={(e) => setEditData({ ...editData, hora_inicio: e.target.value })}
                    required
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Hora Fim</label>
                  <input
                    type="time"
                    step="1"
                    value={editData.hora_fim || ''}
                    onChange={(e) => setEditData({ ...editData, hora_fim: e.target.value || undefined })}
                    className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>
              </div>

              {editData.hora_inicio && editData.hora_fim && (
                <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl px-3 py-2 text-xs flex items-center justify-between text-sky-300 font-medium">
                  <span>Duração recalculada:</span>
                  <span className="font-bold font-mono text-sky-400">
                    {formatDurationPreview(editData.hora_inicio, editData.hora_fim) || '—'}
                  </span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-300 mb-1">Status</label>
                <select
                  value={editData.status || 'em_andamento'}
                  onChange={(e) => setEditData({ ...editData, status: e.target.value as 'em_andamento' | 'finalizado' })}
                  className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                >
                  <option value="em_andamento">Em Andamento / Em Pausa</option>
                  <option value="finalizado">Finalizado</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Observações</label>
                <input
                  type="text"
                  value={editData.observacao || ''}
                  onChange={(e) => setEditData({ ...editData, observacao: e.target.value })}
                  className="w-full bg-[#0d111a] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseEditing}
                  disabled={isEditSubmitting}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isEditSubmitting}
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold"
                >
                  {isEditSubmitting ? 'Atualizando...' : 'Atualizar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
