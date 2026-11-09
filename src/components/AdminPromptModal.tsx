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

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const pass = password.trim();
    
    // Validação da Chave Administrativa Mestra Oficial do Sistema
    let valid = false;
    try {
      const response = await fetch('/api/auth/verify-admin-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: pass }) });
      valid = response.ok && (await response.json()).valid === true;
    } catch { valid = false; }
    if (valid) {
      setPassword('');
      setError(null);
      onSuccess();
      onClose();
    } else {
      setError('Chave de administrador incorreta. Apenas autorizações com a chave master têm permissão.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[12px] max-w-sm w-full p-6 shadow-2xl animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-[rgba(230,215,195,0.1)] mb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-[#F7EFE5] text-sm">Permissão de Administrador</h3>
              <p className="text-[11px] text-[#D4C3B3]">Ação protegida por permissão</p>
            </div>
          </div>
          <button
            onClick={() => {
              setPassword('');
              setError(null);
              onClose();
            }}
            className="text-[#D4C3B3] hover:text-[#F7EFE5] p-1 rounded-[6px] hover:bg-[#2E1C2E] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mb-4">
          <p className="text-xs text-[#D4C3B3] mb-2">{description}</p>
          <div className="bg-[#E08B2B]/10 border border-[#E08B2B]/20 rounded-[6px] p-2.5 text-[11px] text-[#F7EFE5] flex items-start gap-2">
            <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-[#E08B2B]" />
            <span>Digite a senha de administrador ou conecte-se com um usuário com cargo de Administrador.</span>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-2.5 bg-rose-500/15 border border-rose-500/30 rounded-[6px] text-rose-300 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold text-[#D4C3B3] mb-1">Senha de Administrador / Autorizado</label>
            <input
              type="password"
              placeholder="Digite a chave administrativa..."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
              className="w-full bg-[#1A0E1A] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-3 py-2 text-[#F7EFE5] font-mono text-sm placeholder:text-[#B8A898]"
            />
          </div>

          <div className="pt-2 border-t border-[rgba(230,215,195,0.1)] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPassword('');
                setError(null);
                onClose();
              }}
              className="px-4 py-2 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)] font-semibold transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] text-[#140C14] font-bold flex items-center gap-1.5 shadow-lg shadow-[#E08B2B]/20 transition-colors cursor-pointer"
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

