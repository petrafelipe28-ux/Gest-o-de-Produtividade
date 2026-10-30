import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  UserCheck,
  X,
  Lock,
  ArrowLeft,
  Search,
  LogIn,
  Eye,
  EyeOff,
  AlertTriangle,
  CheckCircle2,
  User,
  Shield,
  Users,
  Briefcase
} from 'lucide-react';
import { Supervisor } from '../types';

interface SwitchAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SwitchAccountModal: React.FC<SwitchAccountModalProps> = ({
  isOpen,
  onClose
}) => {
  const { supervisores, currentSupervisor, login } = useApp();

  const [selectedSup, setSelectedSup] = useState<Supervisor | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Reset state when modal opens or closes
  useEffect(() => {
    if (isOpen) {
      setSelectedSup(null);
      setPasswordInput('');
      setShowPassword(false);
      setSearchTerm('');
      setError(null);
      setSuccessMsg(null);
      setLoading(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectAccount = (sup: Supervisor) => {
    setSelectedSup(sup);
    setPasswordInput('');
    setShowPassword(false);
    setError(null);
    setSuccessMsg(null);
  };

  const handleBackToList = () => {
    setSelectedSup(null);
    setPasswordInput('');
    setError(null);
    setSuccessMsg(null);
  };

  const handleSubmitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSup) return;

    if (!passwordInput.trim()) {
      setError(`Digite a senha cadastrada para a conta de ${selectedSup.name}.`);
      return;
    }

    setError(null);
    setLoading(true);

    try {
      // Autenticação real no backend via /api/auth/login
      const loggedUser = await login(selectedSup.email, passwordInput.trim());
      setSuccessMsg(`Autenticado com sucesso! Acessando como ${loggedUser.name}...`);
      
      setTimeout(() => {
        onClose();
      }, 600);
    } catch (err: any) {
      setError(err?.message || 'Senha incorreta para este perfil de funcionário.');
    } finally {
      setLoading(false);
    }
  };

  const filteredSupervisores = supervisores.filter(s =>
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.cargo.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.turno.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-[#FAF6F0] dark:bg-[#1D101D] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header do Modal */}
        <div className="p-4 sm:p-5 border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] bg-[#F3ECE2] dark:bg-[#231523] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#6B1D2F] dark:bg-[#E08B2B] flex items-center justify-center text-white dark:text-[#140C14] shadow-md shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#140C14] dark:text-[#F7EFE5]">
                {selectedSup ? 'Confirmar Acesso à Conta' : 'Alterar Conta / Trocar de Usuário'}
              </h2>
              <p className="text-xs text-[#23121E]/80 dark:text-[#D4C3B3] font-medium mt-0.5">
                {selectedSup 
                  ? `Informe a senha individual cadastrada de ${selectedSup.name}.`
                  : 'Selecione seu perfil cadastrado no sistema para entrar.'
                }
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#23121E] dark:text-[#F7EFE5] hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback Messages */}
        {error && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2 font-bold animate-in fade-in">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2 font-bold animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Corpo do Modal */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
          
          {/* PASSO 1: LISTAGEM DE CONTAS CADASTRADAS */}
          {!selectedSup && (
            <div className="space-y-3.5">
              {/* Campo de Busca */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Buscar colaborador por nome, cargo ou e-mail..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-xl text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F] dark:focus:border-[#E08B2B]"
                />
              </div>

              {/* Lista de Contas Reais carregadas do Banco */}
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {filteredSupervisores.length === 0 ? (
                  <div className="p-8 text-center text-[#23121E]/70 dark:text-[#D4C3B3] text-xs font-bold bg-white dark:bg-[#1A0E1A] rounded-xl border border-[rgba(90,45,60,0.1)]">
                    Nenhuma conta encontrada com este filtro.
                  </div>
                ) : (
                  filteredSupervisores.map(sup => {
                    const isCurrent = currentSupervisor?.id === sup.id;
                   
const cargo = (sup.cargo || '').trim().toLowerCase();

const seloCargo =
  cargo === 'gestor logístico' ||
  cargo === 'gestor logistico' ||
  cargo === 'gestor'
    ? 'GESTOR'
    : cargo.includes('líder') || cargo.includes('lider')
      ? 'LÍDER'
      : null;

                    return (
                      <button
                        key={sup.id}
                        type="button"
                        onClick={() => handleSelectAccount(sup)}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                          isCurrent
                            ? 'bg-[#E08B2B]/10 border-[#E08B2B]/40 hover:bg-[#E08B2B]/20'
                            : 'bg-white dark:bg-[#1A0E1A] border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] hover:border-[#6B1D2F] dark:hover:border-[#E08B2B] hover:shadow-sm'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-white text-sm shadow-xs shrink-0"
                            style={{ backgroundColor: sup.avatarColor || '#6B1D2F' }}
                          >
                            {sup.name.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-extrabold text-[#140C14] dark:text-[#F7EFE5] text-xs sm:text-sm truncate">
                                {sup.name}
                              </span>
                              {isCurrent && (
                                <span className="text-[9px] uppercase font-mono px-2 py-0.5 rounded bg-[#E08B2B] text-[#140C14] font-extrabold shadow-2xs">
                                  Conta Atual
                                </span>
                              )}
                             
{seloCargo && (
  <span className="text-[9px] uppercase font-mono px-1.5 py-0.5 rounded bg-[#6B1D2F] text-white font-bold">
    {seloCargo}
  </span>
)}

                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-[#23121E]/80 dark:text-[#D4C3B3] mt-0.5 font-medium truncate">
                              <span className="text-[#6B1D2F] dark:text-[#E08B2B] font-bold">
                                {sup.cargo}
                              </span>
                              <span>•</span>
                              <span>Turno {sup.turno}</span>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-1.5 text-xs font-bold text-[#6B1D2F] dark:text-[#E08B2B]">
                          <span className="hidden sm:inline">Selecionar</span>
                          <span className="text-base leading-none">→</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* PASSO 2: SOLICITAÇÃO OBRIGATÓRIA DE SENHA DA CONTA SELECIONADA */}
          {selectedSup && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleBackToList}
                className="text-xs font-bold text-[#6B1D2F] dark:text-[#E08B2B] hover:underline flex items-center gap-1.5 cursor-pointer pb-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar para lista de colaboradores</span>
              </button>

              {/* Cartão do Colaborador Selecionado */}
              <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] shadow-xs">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center font-extrabold text-white text-lg shadow-sm shrink-0"
                  style={{ backgroundColor: selectedSup.avatarColor || '#6B1D2F' }}
                >
                  {selectedSup.name.charAt(0)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-extrabold text-sm sm:text-base text-[#140C14] dark:text-[#F7EFE5] truncate">
                      {selectedSup.name}
                    </h3>
                    {selectedSup.cargo === 'Gestor Logístico' ? (
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-[#6B1D2F] text-white font-bold">
                        Gestor Logístico
                      </span>
                    ) : (
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-300 font-bold">
                        {selectedSup.cargo}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#6B1D2F] dark:text-[#E08B2B] font-bold mt-0.5">
                    Turno {selectedSup.turno} • {selectedSup.email}
                  </p>
                </div>
              </div>

              {/* Formulário de Validação de Senha */}
              <form onSubmit={handleSubmitPassword} className="space-y-4 pt-1">
                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1.5">
                    Senha de Acesso de {selectedSup.name} *:
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Digite a senha cadastrada desta conta..."
                      value={passwordInput}
                      onChange={e => setPasswordInput(e.target.value)}
                      autoFocus
                      required
                      className="w-full pl-9 pr-10 py-2.5 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] rounded-xl text-xs sm:text-sm font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F] dark:focus:border-[#E08B2B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-3 text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                      title={showPassword ? 'Ocultar senha' : 'Ver senha'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#23121E]/70 dark:text-[#D4C3B3] mt-1 font-medium">
                    A sessão anterior será encerrada e as permissões de {selectedSup.name} serão carregadas após a validação.
                  </p>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleBackToList}
                    className="py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#2C1A2C] dark:hover:bg-[#382238] text-[#140C14] dark:text-[#F7EFE5] text-xs font-bold transition-colors cursor-pointer border border-gray-300 dark:border-white/10"
                  >
                    Voltar
                  </button>

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#6B1D2F] hover:bg-[#521322] dark:bg-[#E08B2B] dark:hover:bg-[#C87A24] text-white dark:text-[#140C14] text-xs sm:text-sm font-extrabold shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{loading ? 'Validando Senha...' : 'Entrar na Conta Selecionada'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
