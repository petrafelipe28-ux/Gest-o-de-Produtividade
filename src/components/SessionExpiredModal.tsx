import React, { useState } from 'react';
import { Supervisor } from '../types';
import { Lock, Eye, EyeOff, ShieldAlert, ArrowRight, LogIn } from 'lucide-react';

interface SessionExpiredModalProps {
  isOpen: boolean;
  supervisor: Supervisor | null;
  onUnlock: (password: string) => Promise<void>;
  onSwitchAccount: () => void;
}

export const SessionExpiredModal: React.FC<SessionExpiredModalProps> = ({
  isOpen,
  supervisor,
  onUnlock,
  onSwitchAccount
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !supervisor) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Por favor, informe a senha cadastrada da sua conta.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await onUnlock(password.trim());
      setPassword('');
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Senha incorreta para a conta atual. Digite a senha cadastrada.');
    } finally {
      setLoading(false);
    }
  };

  const getInitials = (name: string) => {
    if (!name) return 'CD';
    const parts = name.trim().split(' ');
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  return (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-expired-title"
    >
      <div className="bg-[#FAF6F0] dark:bg-[#1A0E1A] text-[#140C14] dark:text-[#F7EFE5] border-2 border-[#E08B2B]/60 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative overflow-hidden">
        {/* Glow Accent Top */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#E08B2B] via-[#E89E48] to-[#E08B2B]" />

        {/* Header with Warning Icon */}
        <div className="text-center mb-6">
          <div className="w-16 h-16 rounded-2xl bg-[#E08B2B]/15 border border-[#E08B2B]/40 flex items-center justify-center mx-auto mb-3 shadow-inner">
            <ShieldAlert className="w-9 h-9 text-[#E08B2B] animate-pulse" />
          </div>
          <h2 id="session-expired-title" className="text-xl font-black text-[#140C14] dark:text-[#F7EFE5]">
            Sessão Expirada por Inatividade
          </h2>
          <p className="text-xs text-[#23121E]/80 dark:text-[#D4C3B3] mt-1.5 leading-relaxed">
            Por política de segurança patrimonial e operacional, o acesso pausou após <strong className="text-[#E08B2B]">20 minutos sem atividade</strong>. Os dados da sua tela continuam intactos.
          </p>
        </div>

        {/* Active Account Card */}
        <div className="mb-6 p-4 rounded-2xl bg-white dark:bg-[#140C14] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] flex items-center gap-3.5 shadow-sm">
          <div 
            className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-bold text-base shadow-sm shrink-0"
            style={{ backgroundColor: supervisor.avatarColor || '#6B1D2F' }}
          >
            {getInitials(supervisor.name)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-1">
              <h3 className="text-sm font-bold text-[#140C14] dark:text-[#F7EFE5] truncate">
                {supervisor.name}
              </h3>
              <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase tracking-wider bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30 shrink-0">
                Conta Ativa
              </span>
            </div>
            <p className="text-xs text-[#6B1D2F] dark:text-[#E08B2B] font-semibold truncate mt-0.5">
              {supervisor.cargo || 'Operações'} • Turno {supervisor.turno || 'Geral'}
            </p>
            <p className="text-[11px] text-[#23121E]/60 dark:text-[#D4C3B3]/70 font-mono truncate">
              {supervisor.email}
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}

        {/* Password Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1.5">
              Senha da Conta:
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Digite a senha cadastrada desta conta..."
                autoFocus
                className="w-full px-4 py-3 pr-11 rounded-xl text-sm bg-white dark:bg-[#140C14] text-[#140C14] dark:text-[#F7EFE5] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] focus:border-[#E08B2B] focus:ring-2 focus:ring-[#E08B2B]/20 outline-none transition-all font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#23121E]/50 dark:text-[#D4C3B3]/60 hover:text-[#140C14] dark:hover:text-white"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-[#23121E]/60 dark:text-[#D4C3B3]/60 mt-1.5 italic">
              * Digite a senha cadastrada da conta. A Chave Administrativa (Master Key) não é aceita para desbloqueio.
            </p>
          </div>

          <div className="pt-2 space-y-2.5">
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl text-sm font-bold text-[#140C14] bg-[#E08B2B] hover:bg-[#C87A24] active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>{loading ? 'Validando Senha...' : 'Desbloquear e Continuar'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onSwitchAccount}
              disabled={loading}
              className="w-full py-2 px-3 rounded-xl text-xs font-semibold text-[#23121E]/80 dark:text-[#D4C3B3] hover:bg-black/5 dark:hover:bg-white/5 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Trocar de Conta / Entrar como outro colaborador</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
