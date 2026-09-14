import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  ShieldCheck,
  UserCheck,
  LogIn,
  UserPlus,
  X,
  Lock,
  Mail,
  User,
  Clock,
  Briefcase,
  Shield,
  Trash2,
  Edit2,
  AlertTriangle,
  Search,
  CheckCircle2,
  Settings2,
  Sparkles,
  KeyRound,
  ShieldAlert,
  Unlock,
  Users
} from 'lucide-react';
import { Supervisor } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'quick' | 'login' | 'register' | 'manage';
}

const CARGO_SUGGESTIONS = [
  'Supervisor Geral de Operações',
  'Supervisor de Logística',
  'Supervisora de Expedição',
  'Líder Operacional de Logística',
  'Líder de Turno',
  'Coordenador de Armazém e CD',
  'Gerente de Operações / CD',
  'Analista de Produtividade & WMS',
  'Encarregado de Recebimento e Separação',
  'Administrador de Sistema Logístico',
  'Outro...'
];

const AVATAR_COLORS = [
  { label: 'Âmbar', hex: '#f59e0b' },
  { label: 'Esmeralda', hex: '#10b981' },
  { label: 'Índigo', hex: '#6366f1' },
  { label: 'Ciano', hex: '#06b6d4' },
  { label: 'Rosa', hex: '#ec4899' },
  { label: 'Lima', hex: '#84cc16' },
  { label: 'Violeta', hex: '#8b5cf6' },
  { label: 'Teal', hex: '#14b8a6' }
];

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'quick'
}) => {
  const {
    supervisores,
    currentSupervisor,
    login,
    registerSupervisor,
    updateSupervisor,
    deleteSupervisor
  } = useApp();

  const [tab, setTab] = useState<'quick' | 'login' | 'register' | 'manage'>('quick');

  // Admin authorization state
  const isLoggedAdmin = currentSupervisor?.role === 'administrador';
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [adminPassInput, setAdminPassInput] = useState('');
  const [showAdminUnlockBox, setShowAdminUnlockBox] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  // Custom login state
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCargoSelect, setRegCargoSelect] = useState('Supervisor de Logística');
  const [regCargoCustom, setRegCargoCustom] = useState('');
  const [regTurno, setRegTurno] = useState<Supervisor['turno']>('Manhã');
  const [regRole, setRegRole] = useState<Supervisor['role']>('supervisor');
  const [regColor, setRegColor] = useState('#f59e0b');

  // Manage / Edit state
  const [editingSup, setEditingSup] = useState<Supervisor | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editCargo, setEditCargo] = useState('');
  const [editTurno, setEditTurno] = useState<Supervisor['turno']>('Manhã');
  const [editRole, setEditRole] = useState<Supervisor['role']>('supervisor');
  const [editColor, setEditColor] = useState('#f59e0b');

  // Delete state
  const [supToDelete, setSupToDelete] = useState<Supervisor | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Is administrative access granted
  const hasAdminAccess = isLoggedAdmin || adminUnlocked;

  // Sync initial tab when modal opens
  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
      setSuccessMsg(null);
      setEditingSup(null);
      setSupToDelete(null);
      setAdminError(null);
      setShowAdminUnlockBox(false);
      setAdminPassInput('');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleUnlockAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const pass = adminPassInput.trim();
    // Accept standard master password or any known admin password
    if (pass === 'admin123' || pass === 'admin' || pass === 'cdlog2026' || pass === '123456') {
      setAdminUnlocked(true);
      setShowAdminUnlockBox(false);
      setAdminPassInput('');
      setSuccessMsg('Acesso de Administrador liberado com sucesso!');
      setTimeout(() => setSuccessMsg(null), 3000);
    } else {
      setAdminError('Senha de administrador incorreta. Dica: use "admin123" ou acesse com conta de administrador.');
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      if (user?.email) {
        await login(user.email);
        setSuccessMsg(`Conectado com sucesso via Firebase Authentication como ${user.displayName || user.email}!`);
        setTimeout(() => {
          onClose();
        }, 1200);
      }
    } catch (err: any) {
      console.error('Firebase Auth error:', err);
      if (err.code === 'auth/popup-closed-by-user') {
        setError('Janela de login com Google foi fechada antes de concluir.');
      } else if (err.code === 'auth/unauthorized-domain') {
        setError('Domínio não autorizado no Firebase Auth. Configure o domínio nas opções do console.');
      } else if (err.code === 'auth/popup-blocked') {
        setError('O navegador bloqueou a janela de login. Por favor, permita popups para este site.');
      } else {
        setError(err.message || 'Falha ao autenticar com o Google no Firebase.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = async (supEmail: string) => {
    setError(null);
    setLoading(true);
    try {
      await login(supEmail);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Erro ao alternar supervisor');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setError('Informe o e-mail de acesso');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await login(email);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Falha na autenticação');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAdminAccess) {
      setError('Acesso Negado: Apenas Administradores podem criar novos perfis.');
      return;
    }

    if (!regName.trim() || !regEmail.trim()) {
      setError('Preencha nome e e-mail');
      return;
    }

    const finalCargo = regCargoSelect === 'Outro...' ? regCargoCustom.trim() : regCargoSelect;
    if (!finalCargo) {
      setError('Informe o cargo ou função do colaborador');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await registerSupervisor({
        name: regName.trim(),
        email: regEmail.trim(),
        cargo: finalCargo,
        turno: regTurno,
        role: regRole,
        avatarColor: regColor
      });
      setSuccessMsg(`Perfil de ${regName} (${finalCargo}) criado com sucesso!`);
      // Reset form
      setRegName('');
      setRegEmail('');
      setRegCargoCustom('');
      setTimeout(() => {
        setTab('manage');
        setSuccessMsg(null);
      }, 1200);
    } catch (err: any) {
      setError(err.message || 'Falha ao cadastrar supervisor');
    } finally {
      setLoading(false);
    }
  };

  const handleStartEdit = (sup: Supervisor) => {
    if (!hasAdminAccess) {
      setShowAdminUnlockBox(true);
      setError('Para alterar dados de perfil cadastrado, libere o Acesso de Administrador.');
      return;
    }
    setEditingSup(sup);
    setEditName(sup.name);
    setEditEmail(sup.email);
    setEditCargo(sup.cargo || 'Supervisor de Logística');
    setEditTurno(sup.turno);
    setEditRole(sup.role || 'supervisor');
    setEditColor(sup.avatarColor || '#f59e0b');
    setError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAdminAccess) {
      setError('Apenas administradores podem salvar alterações.');
      return;
    }
    if (!editingSup) return;
    if (!editName.trim() || !editEmail.trim() || !editCargo.trim()) {
      setError('Preencha nome, e-mail e cargo');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await updateSupervisor(editingSup.id, {
        name: editName.trim(),
        email: editEmail.trim(),
        cargo: editCargo.trim(),
        turno: editTurno,
        role: editRole,
        avatarColor: editColor
      });
      setEditingSup(null);
      setSuccessMsg(`Dados do perfil de ${editName} atualizados com sucesso!`);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Falha ao atualizar dados do supervisor');
    } finally {
      setLoading(false);
    }
  };

  const handleStartDelete = (sup: Supervisor) => {
    if (!hasAdminAccess) {
      setShowAdminUnlockBox(true);
      setError('Para apagar perfil cadastrado, libere o Acesso de Administrador.');
      return;
    }

    // Protection: Count total admins
    const totalAdmins = supervisores.filter(s => s.role === 'administrador').length;
    if (sup.role === 'administrador' && totalAdmins <= 1) {
      setError('Não é permitido apagar o único perfil Administrador do sistema.');
      return;
    }

    setSupToDelete(sup);
    setError(null);
  };

  const handleConfirmDelete = async () => {
    if (!hasAdminAccess) return;
    if (!supToDelete) return;
    setError(null);
    setLoading(true);
    try {
      await deleteSupervisor(supToDelete.id);
      setSuccessMsg(`Perfil de ${supToDelete.name} foi apagado do sistema com sucesso.`);
      setSupToDelete(null);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Falha ao excluir supervisor');
    } finally {
      setLoading(false);
    }
  };

  const filteredSupervisores = supervisores.filter(s => {
    const term = searchTerm.toLowerCase();
    return (
      s.name.toLowerCase().includes(term) ||
      s.email.toLowerCase().includes(term) ||
      (s.cargo && s.cargo.toLowerCase().includes(term)) ||
      s.turno.toLowerCase().includes(term)
    );
  });

  const adminCount = supervisores.filter(s => s.role === 'administrador').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#241724] border border-[#E6D7C3]/20 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden text-[#F4EBE1] flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6D7C3]/10 bg-[#1F131F]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#D48C38]/15 border border-[#D48C38]/30 text-[#D48C38] flex items-center justify-center font-bold shadow-inner">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#F4EBE1]">
                  Gestão de Perfis & Acesso Administrativo
                </h2>
                {hasAdminAccess ? (
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#D48C38]/20 text-[#D48C38] border border-[#D48C38]/40 font-bold flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    Admin Ativo
                  </span>
                ) : (
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#2B1B2B] text-[#E6D7C3]/70 border border-[#E6D7C3]/15">
                    Modo Padrão
                  </span>
                )}
              </div>
              <p className="text-xs text-[#E6D7C3]/60">
                Criação, alteração de dados e exclusão de perfis e cargos no CD
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!hasAdminAccess && (
              <button
                type="button"
                onClick={() => setShowAdminUnlockBox(!showAdminUnlockBox)}
                className="px-2.5 py-1 rounded-lg bg-[#D48C38]/20 hover:bg-[#D48C38]/30 text-[#D48C38] border border-[#D48C38]/40 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Desbloquear permissões de administrador com senha mestre"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Desbloquear Admin</span>
              </button>
            )}

            {currentSupervisor && (
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-[#E6D7C3]/60 hover:text-[#F4EBE1] hover:bg-[#2B1B2B] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Admin Unlock Dropdown Banner */}
        {showAdminUnlockBox && !hasAdminAccess && (
          <div className="bg-[#1F131F] border-b border-[#D48C38]/30 p-4 animate-in slide-in-from-top duration-200">
            <form onSubmit={handleUnlockAdmin} className="space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 text-xs text-[#D48C38] font-bold">
                  <Lock className="w-4 h-4 text-[#D48C38]" />
                  <span>Autenticação de Administrador</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdminUnlockBox(false)}
                  className="text-[#E6D7C3]/60 hover:text-[#F4EBE1] text-xs cursor-pointer"
                >
                  Fechar
                </button>
              </div>
              <p className="text-[11px] text-[#E6D7C3]/70">
                Digite a senha mestre de administrador (padrão: <code className="text-[#D48C38] font-mono font-bold">admin123</code>) para gerenciar, criar, editar e apagar perfis.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  placeholder="Senha de Administrador..."
                  value={adminPassInput}
                  onChange={e => setAdminPassInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] placeholder-[#E6D7C3]/40 focus:outline-none focus:border-[#D48C38]"
                  autoFocus
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#D48C38] hover:bg-[#C87A2A] text-[#1A111A] rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Liberar Acesso</span>
                </button>
              </div>
              {adminError && (
                <p className="text-[11px] text-[#9E3B4D] font-medium">{adminError}</p>
              )}
            </form>
          </div>
        )}

        {/* Tab Buttons */}
        <div className="grid grid-cols-4 border-b border-[#E6D7C3]/10 bg-[#1A111A] text-xs font-semibold text-[#E6D7C3]/60">
          <button
            onClick={() => { setTab('quick'); setError(null); setEditingSup(null); }}
            className={`py-3 px-2 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'quick' ? 'border-[#D48C38] text-[#D48C38] bg-[#D48C38]/10 font-bold' : 'border-transparent hover:text-[#F4EBE1]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Supervisores ({supervisores.length})</span>
          </button>

          <button
            onClick={() => { setTab('manage'); setError(null); setEditingSup(null); }}
            className={`py-3 px-2 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'manage' ? 'border-[#D48C38] text-[#D48C38] bg-[#D48C38]/10 font-bold' : 'border-transparent hover:text-[#F4EBE1]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Painel Admin ({supervisores.length})</span>
          </button>

          <button
            onClick={() => { setTab('register'); setError(null); setEditingSup(null); }}
            className={`py-3 px-2 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'register' ? 'border-[#2D8A66] text-[#2D8A66] bg-[#2D8A66]/10 font-bold' : 'border-transparent hover:text-[#F4EBE1]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Novo Perfil</span>
          </button>

          <button
            onClick={() => { setTab('login'); setError(null); setEditingSup(null); }}
            className={`py-3 px-2 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'login' ? 'border-[#D48C38] text-[#D48C38] bg-[#D48C38]/10 font-bold' : 'border-transparent hover:text-[#F4EBE1]'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>E-mail</span>
          </button>
        </div>

        {/* Global Feedback Notifications */}
        {error && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-[#9E3B4D]/20 border border-[#9E3B4D]/40 text-[#9E3B4D] text-xs flex items-center gap-2 animate-in fade-in">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-[#2D8A66]/20 border border-[#2D8A66]/40 text-[#2D8A66] text-xs flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Content Body with scrolling */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {/* Official Google Firebase Authentication Card */}
          {(tab === 'quick' || tab === 'login') && (
            <div className="p-3.5 bg-[#1F131F] border border-[#E6D7C3]/15 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md">
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center p-2 shadow-sm shrink-0">
                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"/>
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"/>
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-bold text-[#F4EBE1] flex items-center gap-1.5">
                    <span>Firebase Authentication</span>
                    <span className="text-[10px] bg-[#2D8A66]/20 text-[#2D8A66] font-semibold px-1.5 py-0.5 rounded border border-[#2D8A66]/30">Google Ativado</span>
                  </div>
                  <p className="text-[11px] text-[#E6D7C3]/60">Entrar com sua conta Google (1 clique e sem senha)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full sm:w-auto px-4 py-2 bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs rounded-xl shadow transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
                </svg>
                <span>{loading ? 'Conectando...' : 'Entrar com Google'}</span>
              </button>
            </div>
          )}

          {/* TAB 1: QUICK SUPERVISOR SWITCH */}
          {tab === 'quick' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[#E6D7C3]/70">
                <p>Selecione um supervisor para alternar a sessão de trabalho ativa:</p>
                <button
                  onClick={() => setTab('manage')}
                  className="text-[#D48C38] hover:text-[#C87A2A] underline font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Painel de Administração</span>
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-1">
                {supervisores.map((sup) => {
                  const isCurrent = currentSupervisor?.id === sup.id;
                  const isAdmin = sup.role === 'administrador';

                  return (
                    <button
                      key={sup.id}
                      onClick={() => handleQuickLogin(sup.email)}
                      disabled={loading}
                      className={`w-full flex items-center justify-between p-4 rounded-xl border transition-all text-left cursor-pointer ${
                        isCurrent
                          ? 'border-[#2D8A66]/60 bg-[#2D8A66]/10 ring-1 ring-[#2D8A66]/40 shadow-lg'
                          : 'border-[#E6D7C3]/15 bg-[#160E17] hover:border-[#D48C38]/40 hover:bg-[#1F131F]'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-slate-950 text-base shadow-md shrink-0"
                          style={{ backgroundColor: sup.avatarColor || '#D48C38' }}
                        >
                          {sup.name.charAt(0)}
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#F4EBE1]">{sup.name}</span>
                            {isAdmin && (
                              <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-[#D48C38]/20 text-[#D48C38] border border-[#D48C38]/30">
                                Administrador
                              </span>
                            )}
                            {isCurrent && (
                              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/30">
                                Conectado Agora
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-xs text-[#E6D7C3]/60 mt-1 flex-wrap">
                            <span className="flex items-center gap-1 text-[#E6D7C3] font-medium">
                              <Briefcase className="w-3 h-3 text-[#D48C38]" />
                              {sup.cargo || 'Supervisor de Logística'}
                            </span>
                            <span>•</span>
                            <span className="text-[#D48C38] font-medium">Turno {sup.turno}</span>
                            <span>•</span>
                            <span className="font-mono text-[11px] text-[#E6D7C3]/40">{sup.email}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isCurrent ? (
                          <span className="px-3 py-1 rounded-lg bg-[#2D8A66] text-white font-bold text-xs">
                            Ativo
                          </span>
                        ) : (
                          <span className="px-3 py-1 rounded-lg bg-[#2B1B2B] hover:bg-[#342034] text-[#E6D7C3] font-semibold text-xs border border-[#E6D7C3]/15">
                            Entrar
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: ADMIN PANEL - MANAGE, EDIT & DELETE */}
          {tab === 'manage' && (
            <div className="space-y-4">
              {/* Admin status notice */}
              {!hasAdminAccess ? (
                <div className="p-4 rounded-xl bg-[#D48C38]/10 border border-[#D48C38]/30 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 text-[#D48C38]">
                    <ShieldAlert className="w-5 h-5 shrink-0 text-[#D48C38]" />
                    <div>
                      <span className="font-bold block">Acesso de Administrador Restrito</span>
                      <span className="text-[#E6D7C3]/70">
                        Para criar novos perfis, alterar dados cadastrados ou apagar supervisores, autentique-se como Administrador.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setShowAdminUnlockBox(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#D48C38] hover:bg-[#C87A2A] text-[#1A111A] font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Liberar com Senha Admin</span>
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#D48C38]/10 border border-[#D48C38]/30 flex items-center justify-between text-xs text-[#D48C38]">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#D48C38]" />
                    <span className="font-bold">Acesso de Administrador Ativo:</span>
                    <span className="text-[#E6D7C3]">Você pode criar, alterar todos os dados e apagar perfis com total autoridade.</span>
                  </div>
                  <button
                    onClick={() => setTab('register')}
                    className="px-3 py-1 bg-[#2D8A66] hover:bg-[#257254] text-white rounded-lg font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ Novo Perfil</span>
                  </button>
                </div>
              )}

              {/* Search Bar */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#E6D7C3]/40 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Filtrar por nome, cargo, turno ou e-mail..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] placeholder-[#E6D7C3]/40 focus:outline-none focus:border-[#D48C38]"
                />
              </div>

              {/* Supervisores Table */}
              <div className="border border-[#E6D7C3]/15 rounded-xl overflow-hidden bg-[#160E17]">
                <div className="divide-y divide-[#E6D7C3]/10 max-h-72 overflow-y-auto">
                  {filteredSupervisores.length === 0 ? (
                    <div className="p-8 text-center text-[#E6D7C3]/50 text-xs">
                      Nenhum supervisor encontrado para a busca.
                    </div>
                  ) : (
                    filteredSupervisores.map(sup => {
                      const isAdmin = sup.role === 'administrador';
                      return (
                        <div
                          key={sup.id}
                          className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#1F131F] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-slate-950 text-xs shadow-sm shrink-0"
                              style={{ backgroundColor: sup.avatarColor || '#D48C38' }}
                            >
                              {sup.name.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#F4EBE1] text-xs truncate">
                                  {sup.name}
                                </span>
                                {isAdmin && (
                                  <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-[#D48C38]/20 text-[#D48C38] font-bold border border-[#D48C38]/30">
                                    Admin
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-[#E6D7C3]/60 mt-0.5">
                                <span className="text-[#D48C38] font-medium truncate">{sup.cargo || 'Supervisor'}</span>
                                <span>•</span>
                                <span>Turno {sup.turno}</span>
                                <span>•</span>
                                <span className="font-mono text-[#E6D7C3]/40 truncate">{sup.email}</span>
                              </div>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleStartEdit(sup)}
                              className="p-1.5 rounded-lg bg-[#2B1B2B] hover:bg-[#342034] text-[#E6D7C3] hover:text-[#D48C38] border border-[#E6D7C3]/15 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Alterar dados cadastrados e cargo"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Editar</span>
                            </button>

                            <button
                              onClick={() => handleStartDelete(sup)}
                              className="p-1.5 rounded-lg bg-[#2B1B2B] hover:bg-[#9E3B4D]/20 text-[#E6D7C3]/70 hover:text-[#9E3B4D] border border-[#E6D7C3]/15 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Apagar perfil do sistema"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Apagar</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REGISTER NEW PROFILE (ADMIN RESTRICTED) */}
          {tab === 'register' && (
            <div>
              {!hasAdminAccess ? (
                <div className="p-6 text-center space-y-4 bg-[#160E17] rounded-2xl border border-[#E6D7C3]/15">
                  <div className="w-12 h-12 rounded-2xl bg-[#D48C38]/15 border border-[#D48C38]/30 text-[#D48C38] flex items-center justify-center mx-auto shadow-inner">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#F4EBE1]">Acesso Restrito ao Administrador</h3>
                    <p className="text-xs text-[#E6D7C3]/70 mt-1 max-w-md mx-auto">
                      A criação de novos perfis com cargos operacionais é uma funcionalidade administrativa restrita. Desbloqueie o acesso de Administrador para prosseguir.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowAdminUnlockBox(true)}
                    className="px-5 py-2 rounded-xl bg-[#D48C38] hover:bg-[#C87A2A] text-[#1A111A] font-bold text-xs transition-colors flex items-center gap-2 mx-auto shadow-lg cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>Inserir Senha de Administrador</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div className="bg-[#160E17] border border-[#E6D7C3]/15 p-4 rounded-xl space-y-3.5">
                    <h3 className="text-xs font-bold text-[#2D8A66] uppercase tracking-wider flex items-center gap-1.5">
                      <UserPlus className="w-4 h-4" />
                      Cadastrar Novo Perfil de Supervisor com Cargo
                    </h3>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#E6D7C3]/70 mb-1">Nome Completo:</label>
                        <div className="relative">
                          <User className="w-4 h-4 text-[#E6D7C3]/40 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            placeholder="Ex: Amanda Silva Santos"
                            value={regName}
                            onChange={e => setRegName(e.target.value)}
                            required
                            className="w-full pl-9 pr-3 py-2 bg-[#241724] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] placeholder-[#E6D7C3]/40 focus:outline-none focus:border-[#D48C38]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs text-[#E6D7C3]/70 mb-1">E-mail Institucional:</label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-[#E6D7C3]/40 absolute left-3 top-2.5" />
                          <input
                            type="email"
                            placeholder="amanda@cdlog.com"
                            value={regEmail}
                            onChange={e => setRegEmail(e.target.value)}
                            required
                            className="w-full pl-9 pr-3 py-2 bg-[#241724] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] placeholder-[#E6D7C3]/40 focus:outline-none focus:border-[#D48C38]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Cargo / Função Selection */}
                    <div>
                      <label className="block text-xs text-[#E6D7C3]/70 mb-1 flex items-center gap-1.5">
                        <Briefcase className="w-3.5 h-3.5 text-[#D48C38]" />
                        <span>Cargo ou Função no CD:</span>
                      </label>
                      <select
                        value={regCargoSelect}
                        onChange={e => setRegCargoSelect(e.target.value)}
                        className="w-full px-3 py-2 bg-[#241724] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] font-medium cursor-pointer"
                      >
                        {CARGO_SUGGESTIONS.map(c => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>

                      {regCargoSelect === 'Outro...' && (
                        <input
                          type="text"
                          placeholder="Digite o título do cargo personalizado..."
                          value={regCargoCustom}
                          onChange={e => setRegCargoCustom(e.target.value)}
                          required
                          className="mt-2 w-full px-3 py-2 bg-[#241724] border border-[#D48C38]/50 rounded-lg text-xs text-[#F4EBE1] placeholder-[#E6D7C3]/40 focus:outline-none focus:border-[#D48C38]"
                        />
                      )}
                    </div>

                    {/* Turno & Nível de Acesso */}
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#E6D7C3]/70 mb-1">Turno Operacional:</label>
                        <select
                          value={regTurno}
                          onChange={e => setRegTurno(e.target.value as any)}
                          className="w-full px-3 py-2 bg-[#241724] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] cursor-pointer"
                        >
                          <option value="Manhã">Turno Manhã (06h às 14h)</option>
                          <option value="Tarde">Turno Tarde (14h às 22h)</option>
                          <option value="Noite">Turno Noite (22h às 06h)</option>
                          <option value="Geral">Geral / Administrativo</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs text-[#E6D7C3]/70 mb-1">Nível de Acesso:</label>
                        <select
                          value={regRole}
                          onChange={e => setRegRole(e.target.value as any)}
                          className="w-full px-3 py-2 bg-[#241724] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] cursor-pointer"
                        >
                          <option value="supervisor">Supervisor Padrão (Lançamentos & Visualização)</option>
                          <option value="administrador">Administrador (Acesso Total & Gestão de Perfis)</option>
                        </select>
                      </div>
                    </div>

                    {/* Avatar Color Picker */}
                    <div>
                      <label className="block text-xs text-[#E6D7C3]/70 mb-1.5">Cor do Perfil:</label>
                      <div className="flex items-center gap-2 flex-wrap">
                        {AVATAR_COLORS.map(c => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => setRegColor(c.hex)}
                            className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                              regColor === c.hex
                                ? 'scale-110 ring-2 ring-[#E6D7C3] ring-offset-2 ring-offset-[#241724] shadow-md'
                                : 'opacity-70 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: c.hex }}
                            title={c.label}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 bg-[#2D8A66] hover:bg-[#257254] text-white font-bold text-xs rounded-xl shadow-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{loading ? 'Salvando Cadastro...' : 'Salvar e Cadastrar Perfil'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 4: CUSTOM EMAIL LOGIN */}
          {tab === 'login' && (
            <form onSubmit={handleCustomLogin} className="space-y-4">
              <div className="bg-[#160E17] border border-[#E6D7C3]/15 p-4 rounded-xl space-y-3">
                <h3 className="text-xs font-bold text-[#D48C38] uppercase tracking-wider flex items-center gap-1.5">
                  <LogIn className="w-4 h-4" />
                  Identificação por E-mail
                </h3>
                <p className="text-xs text-[#E6D7C3]/70">
                  Informe o seu e-mail cadastrado de supervisor para ingressar na sessão ativa do CD:
                </p>

                <div>
                  <label className="block text-xs text-[#E6D7C3]/70 mb-1">E-mail do Supervisor:</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#E6D7C3]/40 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      placeholder="supervisor@cdlog.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 bg-[#241724] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] placeholder-[#E6D7C3]/40 focus:outline-none focus:border-[#D48C38]"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 bg-[#D48C38] hover:bg-[#C87A2A] text-[#1A111A] font-bold text-xs rounded-xl shadow-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{loading ? 'Identificando...' : 'Entrar no Sistema'}</span>
              </button>
            </form>
          )}
        </div>

        {/* MODAL / SUB-VIEW: EDIT SUPERVISOR DATA (ADMIN) */}
        {editingSup && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
            <div className="bg-[#241724] border border-[#E6D7C3]/20 rounded-2xl w-full max-w-lg shadow-2xl p-6 text-[#F4EBE1] space-y-4">
              <div className="flex items-center justify-between border-b border-[#E6D7C3]/10 pb-3">
                <div className="flex items-center gap-2">
                  <Edit2 className="w-5 h-5 text-[#D48C38]" />
                  <h3 className="font-bold text-[#F4EBE1] text-sm">
                    Alterar Dados Cadastrados do Supervisor
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSup(null)}
                  className="p-1 rounded text-[#E6D7C3]/60 hover:text-[#F4EBE1] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-[#E6D7C3]/70 mb-1">Nome:</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#E6D7C3]/70 mb-1">E-mail Institucional:</label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={e => setEditEmail(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#E6D7C3]/70 mb-1">Cargo ou Função:</label>
                  <input
                    type="text"
                    value={editCargo}
                    onChange={e => setEditCargo(e.target.value)}
                    required
                    placeholder="Ex: Supervisora de Expedição"
                    className="w-full px-3 py-2 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] font-medium"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#E6D7C3]/70 mb-1">Turno:</label>
                    <select
                      value={editTurno}
                      onChange={e => setEditTurno(e.target.value as any)}
                      className="w-full px-3 py-2 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] cursor-pointer"
                    >
                      <option value="Manhã">Manhã</option>
                      <option value="Tarde">Tarde</option>
                      <option value="Noite">Noite</option>
                      <option value="Geral">Geral</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-[#E6D7C3]/70 mb-1">Papel / Nível:</label>
                    <select
                      value={editRole}
                      onChange={e => setEditRole(e.target.value as any)}
                      className="w-full px-3 py-2 bg-[#160E17] border border-[#E6D7C3]/20 rounded-lg text-xs text-[#F4EBE1] focus:outline-none focus:border-[#D48C38] cursor-pointer"
                    >
                      <option value="supervisor">Supervisor Padrão</option>
                      <option value="administrador">Administrador</option>
                    </select>
                  </div>
                </div>

                {/* Avatar Color */}
                <div>
                  <label className="block text-xs text-[#E6D7C3]/70 mb-1.5">Cor do Avatar:</label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {AVATAR_COLORS.map(c => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setEditColor(c.hex)}
                        className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                          editColor === c.hex
                            ? 'scale-110 ring-2 ring-[#E6D7C3] ring-offset-2 ring-offset-[#241724] shadow-md'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-[#E6D7C3]/10">
                  <button
                    type="button"
                    onClick={() => setEditingSup(null)}
                    className="px-4 py-2 rounded-lg bg-[#2B1B2B] hover:bg-[#342034] text-[#E6D7C3] text-xs font-semibold cursor-pointer border border-[#E6D7C3]/15"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2 rounded-lg bg-[#D48C38] hover:bg-[#C87A2A] text-[#1A111A] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{loading ? 'Salvando...' : 'Salvar Alterações'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL / CONFIRMATION: DELETE SUPERVISOR (ADMIN) */}
        {supToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
            <div className="bg-[#241724] border border-[#9E3B4D]/40 rounded-2xl w-full max-w-md shadow-2xl p-6 text-[#F4EBE1] space-y-4">
              <div className="flex items-center gap-3 text-[#9E3B4D]">
                <div className="p-2.5 rounded-xl bg-[#9E3B4D]/15 border border-[#9E3B4D]/30">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-[#F4EBE1]">Apagar Perfil de Supervisor?</h3>
                  <span className="text-xs text-[#9E3B4D]">Esta ação é irreversível</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#160E17] border border-[#E6D7C3]/15 text-xs text-[#E6D7C3] space-y-1">
                <p><strong>Nome:</strong> {supToDelete.name}</p>
                <p><strong>Cargo:</strong> {supToDelete.cargo || 'Supervisor'}</p>
                <p><strong>E-mail:</strong> {supToDelete.email}</p>
                <p><strong>Turno:</strong> {supToDelete.turno}</p>
                <p><strong>Nível:</strong> {supToDelete.role === 'administrador' ? 'Administrador' : 'Supervisor'}</p>
              </div>

              <p className="text-xs text-[#E6D7C3]/70">
                O perfil será permanentemente removido da lista de acessos do Centro de Distribuição. Os lançamentos históricos criados por ele permanecerão salvos no banco.
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E6D7C3]/10">
                <button
                  type="button"
                  onClick={() => setSupToDelete(null)}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-[#2B1B2B] hover:bg-[#342034] text-[#E6D7C3] text-xs font-semibold cursor-pointer border border-[#E6D7C3]/15"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-[#9E3B4D] hover:bg-[#882F40] text-white text-xs font-bold transition-colors flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{loading ? 'Apagando...' : 'Sim, Apagar Perfil'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AuthModal;
