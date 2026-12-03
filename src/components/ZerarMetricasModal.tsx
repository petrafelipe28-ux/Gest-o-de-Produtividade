import React, { useState, useEffect } from 'react';
import { Separador, Supervisor, RegistroReinicioProdutividade } from '../types';
import { useApp } from '../context/AppContext';
import {
  RotateCcw,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Lock,
  X,
  Users,
  User,
  Calendar,
  KeyRound,
  Eye,
  EyeOff,
  Check,
  ShieldCheck,
  HelpCircle
} from 'lucide-react';
import { getSaoPauloNow, getSaoPauloWeekBoundaries, formatNormalName } from '../utils/dateUtils';

interface ZerarMetricasModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSeparadores: Separador[];
  initialColaboradorId?: string;
  currentSupervisor?: Supervisor | null;
  onSuccess?: (reinicio: RegistroReinicioProdutividade) => void;
}

export const ZerarMetricasModal: React.FC<ZerarMetricasModalProps> = ({
  isOpen,
  onClose,
  activeSeparadores,
  initialColaboradorId,
  currentSupervisor,
  onSuccess
}) => {
  const { zerarMetricasProdutividade } = useApp();

  const [escopo, setEscopo] = useState<'todos' | 'individual'>(
    initialColaboradorId && initialColaboradorId !== 'todos' ? 'individual' : 'todos'
  );
  const [colaboradorId, setColaboradorId] = useState<string>(
    initialColaboradorId && initialColaboradorId !== 'todos' ? initialColaboradorId : (activeSeparadores[0]?.id || '')
  );
  const [periodo, setPeriodo] = useState<'hoje' | 'esta_semana'>('hoje');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [motivo, setMotivo] = useState<string>('');
  const [confirmedExplicit, setConfirmedExplicit] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successFeedback, setSuccessFeedback] = useState<string | null>(null);

  // Sincroniza escopo e colaborador inicial quando o modal abre
  useEffect(() => {
    if (isOpen) {
      if (initialColaboradorId && initialColaboradorId !== 'todos') {
        setEscopo('individual');
        setColaboradorId(initialColaboradorId);
      } else {
        setEscopo('todos');
        if (activeSeparadores.length > 0 && !colaboradorId) {
          setColaboradorId(activeSeparadores[0].id);
        }
      }
      setPassword('');
      setShowPassword(false);
      setMotivo('');
      setConfirmedExplicit(false);
      setErrorMessage(null);
      setSuccessFeedback(null);
    }
  }, [isOpen, initialColaboradorId, activeSeparadores]);

  if (!isOpen) return null;

  const isAdminRole = currentSupervisor?.role === 'administrador';
  const spNow = getSaoPauloNow();
  const weekBounds = getSaoPauloWeekBoundaries();

  // Informações do colaborador ou lista afetada
  const selectedColaborador = activeSeparadores.find(s => s.id === colaboradorId);
  const totalAfetados = escopo === 'todos' ? activeSeparadores.length : 1;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessFeedback(null);

    if (!isAdminRole) {
      setErrorMessage('Permissão negada. Apenas contas com perfil de administrador podem zerar métricas.');
      return;
    }

    if (!password.trim()) {
      setErrorMessage('Digite sua senha de administrador para autorizar a zeragem.');
      return;
    }

    if (!confirmedExplicit) {
      setErrorMessage('Por favor, marque a caixa de confirmação explícita antes de prosseguir.');
      return;
    }

    if (escopo === 'individual' && !colaboradorId) {
      setErrorMessage('Selecione o colaborador que terá as métricas zeradas.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await zerarMetricasProdutividade({
        colaboradorId: escopo === 'todos' ? 'todos' : colaboradorId,
        periodo,
        password: password.trim(),
        motivo: motivo.trim() || undefined
      });

      if (!res.success) {
        setErrorMessage(res.message || res.error || 'Falha ao processar a zeragem de métricas.');
        setIsSubmitting(false);
        return;
      }

      setSuccessFeedback(res.message);
      if (res.reinicio && onSuccess) {
        onSuccess(res.reinicio);
      }

      // Fecha o modal após feedback visual
      setTimeout(() => {
        onClose();
      }, 1400);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Erro inesperado ao zerar métricas de produtividade.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-zerar-metricas-title"
        className="w-full max-w-xl bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[14px] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="p-4 border-b border-[rgba(230,215,195,0.15)] bg-[#1D101D] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[8px] bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="modal-zerar-metricas-title" className="text-base font-bold text-[#F7EFE5]">
                  Zerar Métricas de Produtividade
                </h3>
                <span className="px-2 py-0.5 rounded-[4px] bg-[#E08B2B]/20 text-[#E08B2B] text-[10px] font-bold border border-[#E08B2B]/30 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  Exclusivo Administrador
                </span>
              </div>
              <p className="text-xs text-[#D4C3B3] mt-0.5">
                Reinicia os indicadores de tempo, lotes e ociosidade preservando o histórico de bipes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-8 h-8 rounded-[6px] text-[#D4C3B3] hover:text-[#F7EFE5] hover:bg-[#2E1C2E] flex items-center justify-center transition-colors cursor-pointer"
            title="Fechar janela"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1 text-sm text-[#F7EFE5]">
          {/* Validação de Perfil Não-Admin */}
          {!isAdminRole && (
            <div className="p-3.5 rounded-[8px] bg-red-500/15 border border-red-500/30 text-rose-300 text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <strong className="block text-rose-200">Acesso Restrito a Administradores</strong>
                <span>
                  Sua conta atual ({currentSupervisor?.name || 'Usuário'}) possui perfil <strong>{currentSupervisor?.role || 'supervisor'}</strong>. 
                  Apenas usuários com <code>role === 'administrador'</code> têm permissão para zerar indicadores.
                </span>
              </div>
            </div>
          )}

          {/* 1. Escolha do Escopo de Colaboradores */}
          <div>
            <label className="block text-xs font-semibold text-[#D4C3B3] mb-2 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#E08B2B]" />
              <span>Colaboradores Afetados</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEscopo('todos')}
                className={`p-3 rounded-[8px] border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                  escopo === 'todos'
                    ? 'bg-[#2E1C2E] border-[#E08B2B] text-[#F7EFE5] shadow-sm'
                    : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.15)] text-[#D4C3B3] hover:border-[rgba(230,215,195,0.3)]'
                }`}
              >
                <div className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                  escopo === 'todos' ? 'border-[#E08B2B] bg-[#E08B2B]' : 'border-[#D4C3B3]'
                }`}>
                  {escopo === 'todos' && <div className="w-1.5 h-1.5 rounded-full bg-[#140C14]" />}
                </div>
                <div>
                  <strong className="block text-xs font-bold text-[#F7EFE5]">Todos os Colaboradores</strong>
                  <span className="text-[11px] text-[#B8A898]">
                    Aplica a zeragem para toda a equipe ativa ({activeSeparadores.length} separadores).
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setEscopo('individual')}
                className={`p-3 rounded-[8px] border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                  escopo === 'individual'
                    ? 'bg-[#2E1C2E] border-[#E08B2B] text-[#F7EFE5] shadow-sm'
                    : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.15)] text-[#D4C3B3] hover:border-[rgba(230,215,195,0.3)]'
                }`}
              >
                <div className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                  escopo === 'individual' ? 'border-[#E08B2B] bg-[#E08B2B]' : 'border-[#D4C3B3]'
                }`}>
                  {escopo === 'individual' && <div className="w-1.5 h-1.5 rounded-full bg-[#140C14]" />}
                </div>
                <div>
                  <strong className="block text-xs font-bold text-[#F7EFE5]">Colaborador Específico</strong>
                  <span className="text-[11px] text-[#B8A898]">
                    Zera apenas um colaborador selecionado.
                  </span>
                </div>
              </button>
            </div>

            {/* Dropdown de colaborador individual */}
            {escopo === 'individual' && (
              <div className="mt-2.5">
                <label className="block text-[11px] font-semibold text-[#D4C3B3] mb-1">
                  Selecione o Colaborador:
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#D4C3B3] pointer-events-none" />
                  <select
                    value={colaboradorId}
                    onChange={(e) => setColaboradorId(e.target.value)}
                    className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[8px] pl-9 pr-3 py-2 text-xs text-[#F7EFE5]"
                  >
                    {activeSeparadores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatNormalName(s.nome)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* 2. Escolha do Período */}
          <div>
            <label className="block text-xs font-semibold text-[#D4C3B3] mb-2 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#E08B2B]" />
              <span>Período da Zeragem (Fuso America/Sao_Paulo)</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPeriodo('hoje')}
                className={`p-3 rounded-[8px] border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                  periodo === 'hoje'
                    ? 'bg-[#2E1C2E] border-[#E08B2B] text-[#F7EFE5] shadow-sm'
                    : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.15)] text-[#D4C3B3] hover:border-[rgba(230,215,195,0.3)]'
                }`}
              >
                <div className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                  periodo === 'hoje' ? 'border-[#E08B2B] bg-[#E08B2B]' : 'border-[#D4C3B3]'
                }`}>
                  {periodo === 'hoje' && <div className="w-1.5 h-1.5 rounded-full bg-[#140C14]" />}
                </div>
                <div>
                  <strong className="block text-xs font-bold text-[#F7EFE5]">Hoje</strong>
                  <span className="text-[11px] text-[#B8A898]">
                    {spNow.dateStr} (Jornada atual em São Paulo)
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPeriodo('esta_semana')}
                className={`p-3 rounded-[8px] border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                  periodo === 'esta_semana'
                    ? 'bg-[#2E1C2E] border-[#E08B2B] text-[#F7EFE5] shadow-sm'
                    : 'bg-[#1A0E1A] border-[rgba(230,215,195,0.15)] text-[#D4C3B3] hover:border-[rgba(230,215,195,0.3)]'
                }`}
              >
                <div className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                  periodo === 'esta_semana' ? 'border-[#E08B2B] bg-[#E08B2B]' : 'border-[#D4C3B3]'
                }`}>
                  {periodo === 'esta_semana' && <div className="w-1.5 h-1.5 rounded-full bg-[#140C14]" />}
                </div>
                <div>
                  <strong className="block text-xs font-bold text-[#F7EFE5]">Esta Semana</strong>
                  <span className="text-[11px] text-[#B8A898]">
                    Desde segunda-feira ({weekBounds.mondayDateStr}) até hoje
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* 3. Destaque / Resumo do Impacto da Zeragem */}
          <div className="p-3.5 rounded-[10px] bg-[#1A0E1A] border border-amber-500/25 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-wider">
              <AlertTriangle className="w-4 h-4" />
              <span>Resumo do Impacto da Zeragem</span>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-[rgba(230,215,195,0.1)]">
              <div>
                <span className="text-[#B8A898] block text-[11px]">Quem será afetado:</span>
                <strong className="text-[#F7EFE5] font-semibold">
                  {escopo === 'todos'
                    ? `Todos os ${totalAfetados} colaboradores ativos`
                    : formatNormalName(selectedColaborador?.nome || 'Colaborador selecionado')}
                </strong>
              </div>
              <div>
                <span className="text-[#B8A898] block text-[11px]">Período selecionado:</span>
                <strong className="text-[#E08B2B] font-semibold">
                  {periodo === 'hoje'
                    ? `Hoje (${spNow.dateStr})`
                    : `Esta Semana (${weekBounds.mondayDateStr} até ${spNow.dateStr})`}
                </strong>
              </div>
            </div>

            <div className="pt-2 border-t border-[rgba(230,215,195,0.08)] text-[11px] text-[#D4C3B3] space-y-1">
              <p className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span><strong>Zera indicadores:</strong> Tempo contabilizado, total de lotes e tempo ocioso do período.</span>
              </p>
              <p className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span><strong>Novos bipes:</strong> Iniciarão uma contagem nova, sem recuperar valores ou intervalos anteriores.</span>
              </p>
              <p className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span><strong>Preservação para auditoria:</strong> Picklists, lançamentos e bipes originais NÃO são apagados.</span>
              </p>
            </div>
          </div>

          {/* 4. Confirmação Explícita */}
          <div className="pt-1">
            <label className="flex items-start gap-2.5 p-3 rounded-[8px] bg-[#2E1C2E]/60 border border-[rgba(230,215,195,0.2)] hover:border-[#E08B2B]/50 transition-colors cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedExplicit}
                onChange={(e) => setConfirmedExplicit(e.target.checked)}
                className="mt-0.5 rounded border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#E08B2B] focus:ring-[#E08B2B] cursor-pointer"
              />
              <span className="text-xs text-[#F7EFE5] leading-snug">
                Confirmo explicitamente que desejo reiniciar os indicadores dos colaboradores acima para o período escolhido.
              </span>
            </label>
          </div>

          {/* 5. Senha do Administrador (Obrigatória no Servidor) */}
          <div>
            <label className="block text-xs font-semibold text-[#D4C3B3] mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#E08B2B]" />
                <span>Senha do Administrador ({currentSupervisor?.email})</span>
              </span>
              <span className="text-[10px] text-[#B8A898]">Validação segura no servidor</span>
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha de administrador..."
                disabled={isSubmitting || !isAdminRole}
                className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[8px] pl-3 pr-10 py-2.5 text-xs text-[#F7EFE5] placeholder:text-[#B8A898]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#D4C3B3] hover:text-[#F7EFE5] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* 6. Motivo da Zeragem (Opcional para auditoria) */}
          <div>
            <label className="block text-xs font-semibold text-[#D4C3B3] mb-1 flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-[#B8A898]" />
              <span>Motivo da Zeragem (Opcional para auditoria)</span>
            </label>
            <input
              type="text"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex: Correção de alinhamento operacional, troca de turno..."
              disabled={isSubmitting}
              className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] focus:border-[#E08B2B] rounded-[8px] px-3 py-2 text-xs text-[#F7EFE5] placeholder:text-[#B8A898]"
            />
          </div>

          {/* Feedback messages */}
          {errorMessage && (
            <div className="p-3 rounded-[8px] bg-red-500/15 border border-red-500/30 text-rose-300 text-xs flex items-center gap-2 animate-in fade-in">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successFeedback && (
            <div className="p-3 rounded-[8px] bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successFeedback}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 border-t border-[rgba(230,215,195,0.15)] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-[8px] border border-[rgba(230,215,195,0.2)] hover:bg-[#2E1C2E] text-[#D4C3B3] hover:text-[#F7EFE5] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !isAdminRole || !confirmedExplicit || !password.trim()}
              className="px-4 py-2 rounded-[8px] bg-amber-600 hover:bg-amber-500 text-[#140C14] text-xs font-bold flex items-center gap-1.5 shadow-md shadow-amber-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isSubmitting ? 'animate-spin' : ''}`} />
              <span>{isSubmitting ? 'Zerando métricas...' : 'Confirmar e Zerar Métricas'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
