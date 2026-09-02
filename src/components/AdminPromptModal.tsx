import React, { useState } from 'react';
import { ShieldCheck, Lock, X, AlertTriangle, KeyRound } from 'lucide-react';

interface AdminPromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  title?: string;
  description?: string;
}

export const AdminPromptModal: React.FC<AdminPromptModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  title = 'Autorização de Administrador Necessária',
  description = 'A alteração manual de horários e personalização de registros é restrita a administradores e supervisores autorizados.'
}) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const pass = password.trim();
    
    // Senhas mestras aceitas no sistema
    if (pass === 'admin123' || pass === 'admin' || pass === 'cdlog2026' || pass === '123456') {
      setPassword('');
      setError(null);
      onSuccess();
      onClose();
    } else {
      setError('Senha incorreta. Apenas administradores ou autorizados têm permissão.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#161c28] border border-amber-500/40 rounded-2xl max-w-sm w-full p-6 shadow-2xl animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-100 text-sm">Permissão de Administrador</h3>
              <p className="text-[11px] text-slate-400">Ação protegida por permissão</p>
            </div>
          </div>
          <button
            onClick={() => {
              setPassword('');
              setError(null);
              onClose();
            }}
            className="text-slate-400 hover:text-slate-100 p-1 rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mb-4">
          <p className="text-xs text-slate-300 mb-2">{description}</p>
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5 text-[11px] text-amber-300 flex items-start gap-2">
            <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>Digite a senha de administrador ou conecte-se com um usuário com cargo de Administrador.</span>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-300 mb-1">Senha de Administrador / Autorizado</label>
            <input
              type="password"
              placeholder="Digite a senha..."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
              className="w-full bg-[#0d111a] border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-slate-100 font-mono text-sm"
            />
          </div>

          <div className="pt-2 border-t border-slate-800 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPassword('');
                setError(null);
                onClose();
              }}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 shadow-lg shadow-amber-500/20 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Autorizar</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
