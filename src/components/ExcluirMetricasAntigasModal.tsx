import React, { useState, useEffect, useCallback } from 'react';
import { Supervisor, PreviaExclusaoMetricasAntigasResponse } from '../types';
import { useApp } from '../context/AppContext';
import {
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Lock,
  X,
  Calendar,
  KeyRound,
  Eye,
  EyeOff,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  Info,
  Clock,
  Layers
} from 'lucide-react';
import { isMasterOrAdmin } from '../utils/hierarchy';

interface ExcluirMetricasAntigasModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSupervisor?: Supervisor | null;
  onSuccess?: () => void;
}

export const ExcluirMetricasAntigasModal: React.FC<ExcluirMetricasAntigasModalProps> = ({
  isOpen,
  onClose,
  currentSupervisor,
  onSuccess
}) => {
  const { getPreviaExclusaoMetricasAntigas, excluirMetricasAntigas } = useApp();

  // Data de corte padrão (30 dias atrás em relação à data atual)
  const getDefaultCutoff = () => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  };

  const [dataCorte, setDataCorte] = useState<string>(getDefaultCutoff());
  const [previa, setPrevia] = useState<PreviaExclusaoMetricasAntigasResponse | null>(null);
  const [isLoadingPrevia, setIsLoadingPrevia] = useState<boolean>(false);
  const [previaError, setPreviaError] = useState<string | null>(null);

  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [confirmacaoTexto, setConfirmacaoTexto] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successFeedback, setSuccessFeedback] = useState<string | null>(null);

  // Permissão estrita: apenas cargos de maior nível (Nível 3 / Administrador)
  const isAuthorized = currentSupervisor ? isMasterOrAdmin(currentSupervisor.cargo, currentSupervisor.role, currentSupervisor.email) : false;

  const formatDateBR = (isoDate: string) => {
    if (!isoDate || !isoDate.includes('-')) return isoDate;
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  const carregarPrevia = useCallback(async (corte: string) => {
    if (!corte || !isAuthorized) return;
    setIsLoadingPrevia(true);
    setPreviaError(null);
    try {
      const res = await getPreviaExclusaoMetricasAntigas(corte);
      setPrevia(res);
    } catch (err: any) {
      console.warn('Erro ao carregar prévia de exclusão:', err);
      setPreviaError(err?.message || 'Falha ao consultar quantidade de registros para a data de corte.');
      setPrevia(null);
    } finally {
      setIsLoadingPrevia(false);
    }
  }, [getPreviaExclusaoMetricasAntigas, isAuthorized]);

  // Carrega a prévia sempre que o modal abre ou a data de corte muda
  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setShowPassword(false);
      setConfirmacaoTexto('');
      setErrorMessage(null);
      setSuccessFeedback(null);
      if (dataCorte) {
        carregarPrevia(dataCorte);
      }
    }
  }, [isOpen, dataCorte, carregarPrevia]);

  if (!isOpen) return null;

  const setPresetDays = (daysAgo: number) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const dateStr = d.toISOString().split('T')[0];
    setDataCorte(dateStr);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessFeedback(null);

    if (!isAuthorized) {
      setErrorMessage('Permissão negada. Apenas contas dos cargos de maior nível (Gestão Superior / Administrador) podem excluir métricas antigas.');
      return;
    }

    if (!dataCorte) {
      setErrorMessage('Selecione uma data de corte válida.');
      return;
    }

    if (!previa || !previa.temRegistros) {
      setErrorMessage('Não há registros de métricas anteriores à data de corte para excluir.');
      return;
    }

    if (confirmacaoTexto.trim() !== 'EXCLUIR') {
      setErrorMessage('Digite exatamente a palavra EXCLUIR em letras maiúsculas para confirmar.');
      return;
    }

    if (!password.trim()) {
      setErrorMessage('Digite sua senha para autorizar a exclusão.');
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await excluirMetricasAntigas({
        dataCorte,
        password: password.trim(),
        confirmacao: confirmacaoTexto.trim()
      });

      setSuccessFeedback(res.message || 'Métricas antigas excluídas com sucesso!');
      setPassword('');
      setConfirmacaoTexto('');

      if (onSuccess) {
        onSuccess();
      }

      // Atualiza a prévia após exclusão
      await carregarPrevia(dataCorte);
    } catch (err: any) {
      console.error('Erro na exclusão de métricas antigas:', err);
      setErrorMessage(err?.message || 'Falha ao processar exclusão de métricas antigas no servidor.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="excluir-metricas-titulo"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in"
    >
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[12px] shadow-2xl max-w-xl w-full max-h-[92vh] flex flex-col overflow-hidden text-[#F7EFE5]">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[8px] bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 id="excluir-metricas-titulo" className="font-bold text-base text-[#F7EFE5]">
                Excluir Métricas Antigas
              </h3>
              <p className="text-xs text-[#D4C3B3]">
                Histórico de Bipes & Intervalos Operacionais
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[5px] bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] font-semibold">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              Nível Superior
            </span>
            <button
              type="button"
              aria-label="Fechar janela"
              disabled={isSubmitting}
              onClick={onClose}
              className="w-8 h-8 rounded-[6px] text-[#D4C3B3] hover:text-[#F7EFE5] hover:bg-[#2E1C2E] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Form & Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs sm:text-sm">
          {/* Instruções */}
          <p className="text-[#D4C3B3] leading-relaxed">
            Selecione uma data de corte. Todas as métricas de tempo de operação e intervalos calculados <strong className="text-[#F7EFE5]">anteriores a essa data</strong> serão removidos desta funcionalidade.
          </p>

          {/* Seleção da Data de Corte */}
          <div className="bg-[#1A0E1A] p-3.5 rounded-[8px] border border-[rgba(230,215,195,0.15)] space-y-2.5">
            <label className="block text-[#F7EFE5] font-semibold text-xs">
              Data de Corte (Registros estritamente anteriores a este dia serão excluídos):
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#E08B2B]" />
                <input
                  type="date"
                  value={dataCorte}
                  disabled={isSubmitting}
                  onChange={(e) => setDataCorte(e.target.value)}
                  required
                  className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#231523] text-[#F7EFE5] pl-9 pr-3 py-2 text-xs sm:text-sm font-mono focus:border-[#E08B2B] focus:outline-none"
                />
              </div>

              {/* Botões de Atalho */}
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPresetDays(15)}
                  className="px-2 py-1 rounded bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] cursor-pointer"
                >
                  15 dias atrás
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPresetDays(30)}
                  className="px-2 py-1 rounded bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] cursor-pointer"
                >
                  30 dias atrás
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPresetDays(60)}
                  className="px-2 py-1 rounded bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] cursor-pointer"
                >
                  60 dias atrás
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPresetDays(90)}
                  className="px-2 py-1 rounded bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] cursor-pointer"
                >
                  90 dias atrás
                </button>
              </div>
            </div>
          </div>

          {/* Card de Prévia dos Registros e Período Afetado */}
          <div className="bg-[#1A0E1A] p-4 rounded-[8px] border border-[rgba(230,215,195,0.15)] space-y-2.5">
            <div className="flex items-center justify-between border-b border-[rgba(230,215,195,0.1)] pb-2">
              <span className="font-semibold text-xs text-[#E08B2B] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Prévia de Registros e Período Afetado
              </span>
              {isLoadingPrevia && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#D4C3B3]">
                  <Loader2 className="w-3 h-3 text-[#E08B2B] animate-spin" />
                  Calculando...
                </span>
              )}
            </div>

            {previaError ? (
              <div className="text-rose-400 text-xs py-1">
                {previaError}
              </div>
            ) : previa ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-[#D4C3B3]">Data de corte selecionada:</span>
                  <span className="font-mono font-bold text-[#F7EFE5]">
                    {previa.dataCorteFormatada}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-[#D4C3B3]">Período que será afetado:</span>
                  <span className="font-mono text-[#F7EFE5]">
                    {previa.periodoAfetado
                      ? `${formatDateBR(previa.periodoAfetado.inicio)} até ${formatDateBR(previa.periodoAfetado.fim)}`
                      : 'Nenhum registro anterior à data'}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-[#D4C3B3]">Registros de medição e intervalos:</span>
                  <span className={`font-mono font-bold ${previa.totalRegistros > 0 ? 'text-rose-400 text-sm' : 'text-[#B8A898]'}`}>
                    {previa.totalRegistros} {previa.totalRegistros === 1 ? 'registro' : 'registros'}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-[#D4C3B3]">Separadores com métricas no período:</span>
                  <span className="font-mono text-[#F7EFE5]">
                    {previa.operadoresAfetadosCount} {previa.operadoresAfetadosCount === 1 ? 'colaborador' : 'colaboradores'}
                  </span>
                </div>

                {!previa.temRegistros && (
                  <div className="mt-2 p-2.5 rounded-[6px] bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] leading-relaxed">
                    Não existem métricas operacionais anteriores a {previa.dataCorteFormatada}. Nenhuma exclusão é necessária para esta data.
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Garantia de Integridade e Preservação de Lançamentos Compartilhados */}
          <div className="p-3.5 rounded-[8px] bg-emerald-500/10 border border-emerald-500/25 text-emerald-900 text-xs leading-relaxed flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-800 shrink-0 mt-0.5" />
            <div>
              <strong className="text-emerald-900 block mb-0.5 font-semibold">
                Garantia de Preservação de Dados Compartilhados:
              </strong>
              Lançamentos operacionais de caixas, pedidos, estoques, cadastros de colaboradores e o <strong className="text-emerald-900">Ranking de Desempenho</strong> permanecerão 100% intactos e preservados. Apenas as métricas de tempo e intervalos calculados desta funcionalidade serão removidos.
            </div>
          </div>

          {/* Alerta de Irreversibilidade */}
          <div className="p-3 rounded-[8px] bg-rose-500/10 border border-rose-500/30 text-rose-900 text-xs leading-relaxed flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-800 shrink-0 mt-0.5" />
            <div>
              <strong className="text-rose-900 font-semibold block mb-0.5">Operação Irreversível:</strong>
              Uma vez confirmada, a exclusão dessas métricas não poderá ser desfeita.
            </div>
          </div>

          {/* Campos de Confirmação Exclusiva */}
          <div className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-semibold text-[#F7EFE5] mb-1">
                Confirme sua senha de administrador / gestor
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  required
                  placeholder="Sua senha"
                  className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#F7EFE5] pl-3 pr-10 py-2 text-xs sm:text-sm focus:border-[#E08B2B] focus:outline-none"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#D4C3B3] hover:text-[#F7EFE5]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F7EFE5] mb-1">
                Digite <span className="font-mono text-rose-400 font-bold">EXCLUIR</span> para confirmar
              </label>
              <input
                type="text"
                value={confirmacaoTexto}
                onChange={(e) => setConfirmacaoTexto(e.target.value)}
                disabled={isSubmitting}
                required
                autoComplete="off"
                spellCheck={false}
                placeholder="EXCLUIR"
                className="w-full rounded-[6px] border border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#F7EFE5] px-3 py-2 text-xs sm:text-sm font-mono focus:border-rose-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Feedback de Erro ou Sucesso */}
          {errorMessage && (
            <div className="p-3 rounded-[6px] bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-medium leading-relaxed">
              {errorMessage}
            </div>
          )}

          {successFeedback && (
            <div className="p-3 rounded-[6px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold leading-relaxed flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successFeedback}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-3 border-t border-[rgba(230,215,195,0.15)] flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={
                isSubmitting ||
                isLoadingPrevia ||
                !previa?.temRegistros ||
                confirmacaoTexto.trim() !== 'EXCLUIR' ||
                !password.trim()
              }
              className="px-4 py-2 rounded-[6px] bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Excluindo métricas...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirmar Exclusão Definitiva</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
