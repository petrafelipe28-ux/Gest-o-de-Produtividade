import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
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
  KeyRound,
  ShieldAlert,
  Unlock,
  Users,
  Eye,
  EyeOff,
  ArrowLeft,
  RotateCcw
} from 'lucide-react';
import { Supervisor } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'quick' | 'login' | 'register' | 'manage' | 'changePassword' | 'forgotPassword';
}

const MASTER_ADMIN_EMAIL = 'petrafelipe28@gmail.com';
const ADMIN_MASTER_KEY = 'Vdaxis2018';

// Cargos padrão disponíveis para qualquer funcionário
const STANDARD_CARGOS = [
  'Supervisor de Logística',
  'Supervisora de Expedição',
  'Líder Operacional de Logística',
  'Líder de Turno',
  'Coordenador de Armazém e CD',
  'Gerente de Operações / CD',
  'Analista de Produtividade & WMS',
  'Encarregado de Recebimento e Separação',
  'Outro...'
];

// Funções de Nível Superior - Exclusivas do Felipe Petra (ou com chave administrativa master)
const SUPERIOR_ROLES = [
  'Gestor Logístico',
  'Administrador Geral de Operações'
];

const AVATAR_COLORS = [
  { label: 'Bordeaux Petra', hex: '#6B1D2F' },
  { label: 'Âmbar CD', hex: '#E08B2B' },
  { label: 'Esmeralda', hex: '#10b981' },
  { label: 'Índigo', hex: '#6366f1' },
  { label: 'Ciano', hex: '#06b6d4' },
  { label: 'Rosa', hex: '#ec4899' },
  { label: 'Lima', hex: '#84cc16' },
  { label: 'Violeta', hex: '#8b5cf6' }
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
    deleteSupervisor,
    changePassword,
    resetPassword,
    resetAccountsToOnlyFelipe
  } = useApp();

  const [tab, setTab] = useState<'quick' | 'login' | 'register' | 'manage' | 'changePassword' | 'forgotPassword'>('quick');

  // Seleção de perfil para autenticação por senha
  const [selectedSupForLogin, setSelectedSupForLogin] = useState<Supervisor | null>(null);
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Login manual com e-mail
  const [emailInput, setEmailInput] = useState('');
  const [emailPassInput, setEmailPassInput] = useState('');
  const [showEmailPass, setShowEmailPass] = useState(false);

  // Admin authorization state
  const isLoggedAdmin = currentSupervisor?.role === 'administrador' || currentSupervisor?.email.toLowerCase() === MASTER_ADMIN_EMAIL;
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [adminPassInput, setAdminPassInput] = useState('');
  const [showAdminUnlockBox, setShowAdminUnlockBox] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  // Feedback states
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
  const [regColor, setRegColor] = useState('#6B1D2F');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Change Password state
  const [cpCurrentPassword, setCpCurrentPassword] = useState('');
  const [cpNewPassword, setCpNewPassword] = useState('');
  const [cpConfirmPassword, setCpConfirmPassword] = useState('');
  const [showCpPass, setShowCpPass] = useState(false);

  // Forgot Password / Recovery state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotAdminKey, setForgotAdminKey] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotPass, setShowForgotPass] = useState(false);

  // Manage / Edit state
  const [editingSup, setEditingSup] = useState<Supervisor | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editCargo, setEditCargo] = useState('');
  const [editTurno, setEditTurno] = useState<Supervisor['turno']>('Manhã');
  const [editRole, setEditRole] = useState<Supervisor['role']>('supervisor');
  const [editColor, setEditColor] = useState('#6B1D2F');
  const [editNewPassword, setEditNewPassword] = useState('');

  // Delete & Purge state
  const [supToDelete, setSupToDelete] = useState<Supervisor | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
  const [purgeKeyInput, setPurgeKeyInput] = useState('');

  const hasAdminAccess = isLoggedAdmin || adminUnlocked;
  const isFelipeLogged = currentSupervisor?.email.toLowerCase() === MASTER_ADMIN_EMAIL;

  // Sincroniza estado inicial ao abrir modal
  useEffect(() => {
    if (isOpen) {
      setTab(initialTab || 'quick');
      setError(null);
      setSuccessMsg(null);
      setSelectedSupForLogin(null);
      setLoginPassword('');
      setShowPassword(false);
      setEditingSup(null);
      setSupToDelete(null);
      setAdminError(null);
      setShowAdminUnlockBox(false);
      setAdminPassInput('');
      setRegPassword('');
      setRegConfirmPassword('');
      setCpCurrentPassword('');
      setCpNewPassword('');
      setCpConfirmPassword('');
      setForgotAdminKey('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setShowPurgeConfirm(false);
      setPurgeKeyInput('');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  // Desbloqueio administrativo com chave mestra Vdaxis2018
  const handleUnlockAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const pass = adminPassInput.trim();
    if (pass === ADMIN_MASTER_KEY) {
      setAdminUnlocked(true);
      setShowAdminUnlockBox(false);
      setAdminPassInput('');
      setSuccessMsg('Autorização de Administrador Master liberada com sucesso!');
      setTimeout(() => setSuccessMsg(null), 3000);
    } else {
      setAdminError('Chave administrativa incorreta. Insira a chave master oficial do CD.');
    }
  };

  // 1. LOGIN POR SELEÇÃO DE PERFIL COM SENHA OBRIGATÓRIA
  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupForLogin) return;
    if (!loginPassword.trim()) {
      setError('A senha é obrigatória para acessar esta conta.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await login(selectedSupForLogin.email, loginPassword.trim());
      setSuccessMsg(`Bem-vindo, ${selectedSupForLogin.name}! Acesso liberado com sucesso.`);
      setTimeout(() => {
        onClose();
        setSuccessMsg(null);
      }, 900);
    } catch (err: any) {
      setError(err?.message || 'Senha incorreta para esta conta. Verifique ou utilize "Esqueci minha senha".');
    } finally {
      setLoading(false);
    }
  };

  // 2. LOGIN MANUAL POR E-MAIL + SENHA
  const handleCustomLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) {
      setError('Informe o e-mail de acesso');
      return;
    }
    if (!emailPassInput.trim()) {
      setError('A senha é obrigatória para entrar no sistema.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const sup = await login(emailInput.trim(), emailPassInput.trim());
      setSuccessMsg(`Bem-vindo, ${sup.name}! Acesso liberado.`);
      setTimeout(() => {
        onClose();
        setSuccessMsg(null);
      }, 900);
    } catch (err: any) {
      setError(err?.message || 'Falha na autenticação. Verifique os dados e a senha.');
    } finally {
      setLoading(false);
    }
  };

  // 3. CADASTRO DE NOVO FUNCIONÁRIO COM SENHA OBRIGATÓRIA E VALIDAÇÃO DE FUNÇÕES
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!regName.trim() || !regEmail.trim()) {
      setError('Preencha nome completo e e-mail.');
      return;
    }

    const finalCargo = regCargoSelect === 'Outro...' ? regCargoCustom.trim() : regCargoSelect;
    if (!finalCargo) {
      setError('Informe o cargo ou função do colaborador.');
      return;
    }

    // Validação estrita de funções de nível superior
    const isTargetSuperior = SUPERIOR_ROLES.includes(finalCargo) || regRole === 'administrador';
    if (isTargetSuperior && !hasAdminAccess && !isFelipeLogged) {
      setError('Funções de nível superior (Gestor Logístico / Administrador) só podem ser atribuídas pelo Felipe Petra ou com chave administrativa master.');
      return;
    }

    if (!regPassword || regPassword.trim().length < 4) {
      setError('A criação de senha é obrigatória para o perfil (mínimo de 4 caracteres).');
      return;
    }

    if (regPassword.trim() !== regConfirmPassword.trim()) {
      setError('A confirmação de senha não confere com a senha digitada.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const newSup = await registerSupervisor({
        name: regName.trim(),
        email: regEmail.trim(),
        cargo: finalCargo,
        turno: regTurno,
        role: (hasAdminAccess || isFelipeLogged) ? regRole : 'supervisor',
        avatarColor: regColor,
        password: regPassword.trim(),
        confirmPassword: regConfirmPassword.trim(),
        adminKey: hasAdminAccess ? ADMIN_MASTER_KEY : undefined
      });

      setSuccessMsg(`Perfil de ${newSup.name} criado com sucesso! Digite sua senha para entrar.`);
      // Limpa campos
      setRegName('');
      setRegEmail('');
      setRegCargoCustom('');
      setRegPassword('');
      setRegConfirmPassword('');
      
      // Abre a tela de senha para o novo perfil
      setSelectedSupForLogin(newSup);
      setTab('quick');
    } catch (err: any) {
      setError(err?.message || 'Falha ao cadastrar funcionário.');
    } finally {
      setLoading(false);
    }
  };

  // 4. ALTERAÇÃO DE SENHA PELO PRÓPRIO FUNCIONÁRIO
  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSupervisor) {
      setError('Conecte-se a uma conta antes de alterar sua senha.');
      return;
    }

    if (!cpNewPassword || cpNewPassword.trim().length < 4) {
      setError('A nova senha deve possuir pelo menos 4 caracteres.');
      return;
    }

    if (cpNewPassword.trim() !== cpConfirmPassword.trim()) {
      setError('A confirmação da nova senha não confere.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await changePassword({
        email: currentSupervisor.email,
        currentPassword: cpCurrentPassword.trim(),
        newPassword: cpNewPassword.trim(),
        confirmNewPassword: cpConfirmPassword.trim()
      });

      setSuccessMsg('Senha alterada com sucesso! Suas novas credenciais estão atualizadas.');
      setCpCurrentPassword('');
      setCpNewPassword('');
      setCpConfirmPassword('');
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err: any) {
      setError(err?.message || 'Falha ao alterar senha. Verifique a senha atual.');
    } finally {
      setLoading(false);
    }
  };

  // 5. RECUPERAÇÃO DE SENHA ("ESQUECI MINHA SENHA") COM VALIDAÇÃO SEGURA
  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      setError('Selecione ou informe o e-mail do funcionário.');
      return;
    }

    if (!forgotAdminKey.trim()) {
      setError('A chave de autorização administrativa é obrigatória para validar com segurança a redefinição.');
      return;
    }

    if (!forgotNewPassword || forgotNewPassword.trim().length < 4) {
      setError('A nova senha deve possuir no mínimo 4 caracteres.');
      return;
    }

    if (forgotNewPassword.trim() !== forgotConfirmPassword.trim()) {
      setError('A confirmação da nova senha não confere.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await resetPassword({
        email: forgotEmail.trim(),
        adminKey: forgotAdminKey.trim(),
        newPassword: forgotNewPassword.trim(),
        confirmNewPassword: forgotConfirmPassword.trim()
      });

      setSuccessMsg('Senha redefinida com sucesso! Agora você já pode entrar com a nova senha.');
      const targetSup = supervisores.find(s => s.email.toLowerCase() === forgotEmail.trim().toLowerCase());
      setForgotAdminKey('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      
      if (targetSup) {
        setSelectedSupForLogin(targetSup);
        setTab('quick');
      } else {
        setTab('login');
      }
    } catch (err: any) {
      setError(err?.message || 'Falha na validação de autorização. Verifique a chave administrativa.');
    } finally {
      setLoading(false);
    }
  };

  // 6. EDIÇÃO ADMINISTRATIVA DE FUNCIONÁRIO
  const handleStartEdit = (sup: Supervisor) => {
    if (!hasAdminAccess) {
      setShowAdminUnlockBox(true);
      setError('Para alterar dados de perfil, informe a Chave de Administrador Master.');
      return;
    }
    setEditingSup(sup);
    setEditName(sup.name);
    setEditEmail(sup.email);
    setEditCargo(sup.cargo || 'Supervisor de Logística');
    setEditTurno(sup.turno);
    setEditRole(sup.role || 'supervisor');
    setEditColor(sup.avatarColor || '#6B1D2F');
    setEditNewPassword('');
    setError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSup) return;
    if (!editName.trim() || !editEmail.trim() || !editCargo.trim()) {
      setError('Preencha nome, e-mail e cargo.');
      return;
    }

    // Validação de superior role
    const isTargetSuperior = SUPERIOR_ROLES.includes(editCargo) || editRole === 'administrador';
    if (isTargetSuperior && !hasAdminAccess && !isFelipeLogged) {
      setError('Apenas Felipe Petra ou com a chave master pode atribuir funções de nível superior.');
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
      }, hasAdminAccess ? ADMIN_MASTER_KEY : undefined);

      // Se informou nova senha na edição administrativa
      if (editNewPassword.trim()) {
        await resetPassword({
          email: editEmail.trim(),
          adminKey: ADMIN_MASTER_KEY,
          newPassword: editNewPassword.trim(),
          confirmNewPassword: editNewPassword.trim()
        });
      }

      setEditingSup(null);
      setSuccessMsg(`Dados do funcionário ${editName} atualizados com sucesso!`);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err?.message || 'Falha ao atualizar dados do funcionário.');
    } finally {
      setLoading(false);
    }
  };

  // 7. EXCLUSÃO DE FUNCIONÁRIO
  const handleStartDelete = (sup: Supervisor) => {
    if (!hasAdminAccess) {
      setShowAdminUnlockBox(true);
      setError('Para apagar perfil, libere o Acesso com a Chave de Administrador.');
      return;
    }

    if (sup.id === 'sup_admin_felipe' || sup.email.toLowerCase() === MASTER_ADMIN_EMAIL) {
      setError('A conta principal de Felipe Petra (Gestor Logístico) não pode ser excluída.');
      return;
    }

    setSupToDelete(sup);
    setError(null);
  };

  const handleConfirmDelete = async () => {
    if (!supToDelete) return;
    setError(null);
    setLoading(true);
    try {
      await deleteSupervisor(supToDelete.id, ADMIN_MASTER_KEY);
      setSuccessMsg(`Perfil de ${supToDelete.name} excluído do sistema.`);
      setSupToDelete(null);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err?.message || 'Falha ao apagar perfil.');
    } finally {
      setLoading(false);
    }
  };

  // 8. PURGE / RESET PARA MANTER APENAS FELIPE
  const handlePurgeAccounts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (purgeKeyInput.trim() !== ADMIN_MASTER_KEY) {
      setError('Chave de autorização administrativa incorreta.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await resetAccountsToOnlyFelipe(ADMIN_MASTER_KEY);
      setShowPurgeConfirm(false);
      setPurgeKeyInput('');
      setSuccessMsg('Todas as outras contas foram limpas. Apenas Felipe Petra mantido.');
    } catch (err: any) {
      setError(err?.message || 'Falha ao redefinir contas.');
    } finally {
      setLoading(false);
    }
  };

  const filteredSupervisores = supervisores.filter(s =>
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.cargo.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.turno.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-[#FAF6F0] dark:bg-[#1D101D] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header Superior */}
        <div className="p-4 sm:p-5 border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] bg-[#F3ECE2] dark:bg-[#231523] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#6B1D2F] dark:bg-[#E08B2B] flex items-center justify-center text-white dark:text-[#140C14] shadow-md shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-[#140C14] dark:text-[#F7EFE5]">
                  Controle de Acesso & Perfis
                </h2>
                {hasAdminAccess ? (
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] border border-[#E08B2B]/40 font-bold flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    Admin Master
                  </span>
                ) : (
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#6B1D2F]/15 dark:bg-[#2C1A2C] text-[#6B1D2F] dark:text-[#F7EFE5] border border-[rgba(90,45,60,0.2)] font-bold">
                    Autenticação por Senha
                  </span>
                )}
              </div>
              <p className="text-xs text-[#23121E]/80 dark:text-[#D4C3B3] font-medium mt-0.5">
                Cada funcionário possui sua própria senha individual. Entrada protegida.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!hasAdminAccess && (
              <button
                type="button"
                onClick={() => setShowAdminUnlockBox(!showAdminUnlockBox)}
                className="px-2.5 py-1 rounded-lg bg-[#E08B2B]/20 hover:bg-[#E08B2B]/30 text-[#6B1D2F] dark:text-[#E08B2B] border border-[#E08B2B]/40 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Desbloquear permissões com Chave Administrativa Master (Vdaxis2018)"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chave Master</span>
              </button>
            )}

            {currentSupervisor && (
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-[#23121E] dark:text-[#F7EFE5] hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Dropdown de Desbloqueio da Chave Administrativa Master */}
        {showAdminUnlockBox && !hasAdminAccess && (
          <div className="bg-[#F8EFE4] dark:bg-[#180B18] border-b border-[#E08B2B]/30 p-4 animate-in slide-in-from-top duration-200">
            <form onSubmit={handleUnlockAdmin} className="space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 text-xs text-[#6B1D2F] dark:text-[#E08B2B] font-bold">
                  <KeyRound className="w-4 h-4 text-[#E08B2B]" />
                  <span>Autorização Administrativa Master</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdminUnlockBox(false)}
                  className="text-[#23121E] dark:text-[#F7EFE5] text-xs cursor-pointer font-bold"
                >
                  Fechar
                </button>
              </div>
              <p className="text-[11px] text-[#23121E]/80 dark:text-[#D4C3B3]">
                Insira a Chave Administrativa Oficial (<strong>Vdaxis2018</strong>) para autorizações restritas de gestão e funções superiores.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  placeholder="Chave de Administrador Master..."
                  value={adminPassInput}
                  onChange={e => setAdminPassInput(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white dark:bg-[#1F131F] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.3)] rounded-lg text-xs font-bold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                  autoFocus
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#6B1D2F] dark:bg-[#E08B2B] text-white dark:text-[#140C14] font-bold rounded-lg text-xs transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Validar Chave</span>
                </button>
              </div>
              {adminError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-bold">{adminError}</p>
              )}
            </form>
          </div>
        )}

        {/* Barra de Abas de Navegação */}
        <div className="flex border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.2)] bg-[#EFE6DC] dark:bg-[#140C14] text-xs font-bold overflow-x-auto">
          <button
            onClick={() => { setTab('quick'); setError(null); setSelectedSupForLogin(null); }}
            className={`py-3 px-3 border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === 'quick'
                ? 'border-[#6B1D2F] dark:border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Contas / Perfis ({supervisores.length})</span>
          </button>

          <button
            onClick={() => { setTab('register'); setError(null); }}
            className={`py-3 px-3 border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === 'register'
                ? 'border-[#2D8A66] dark:border-[#E08B2B] text-[#2D8A66] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 text-[#2D8A66]" />
            <span className="text-[#2D8A66]">Criar Perfil</span>
          </button>

          <button
            onClick={() => { setTab('login'); setError(null); }}
            className={`py-3 px-3 border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === 'login'
                ? 'border-[#6B1D2F] dark:border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Entrar com E-mail</span>
          </button>

          <button
            onClick={() => { setTab('changePassword'); setError(null); }}
            className={`py-3 px-3 border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === 'changePassword'
                ? 'border-[#6B1D2F] dark:border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Alterar Senha</span>
          </button>

          <button
            onClick={() => { setTab('forgotPassword'); setError(null); }}
            className={`py-3 px-3 border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === 'forgotPassword'
                ? 'border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-[#E08B2B]" />
            <span>Esqueci a Senha</span>
          </button>

          <button
            onClick={() => { setTab('manage'); setError(null); setEditingSup(null); }}
            className={`py-3 px-3 border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === 'manage'
                ? 'border-[#6B1D2F] dark:border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Painel Admin</span>
          </button>
        </div>

        {/* Banners de Notificação e Erro */}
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

        {/* Corpo do Conteúdo */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">

          {/* ABA 1: LISTAGEM DE CONTAS E PROMPT AUTOMÁTICO DE SENHA */}
          {tab === 'quick' && (
            <div>
              {/* SE UM PERFIL FOI SELECIONADO: EXIBE TELA DE SOLICITAÇÃO DE SENHA */}
              {selectedSupForLogin ? (
                <div className="bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-2xl p-5 sm:p-6 shadow-md space-y-4 animate-in zoom-in-95">
                  <div className="flex items-center justify-between pb-3 border-b border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.1)]">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSupForLogin(null);
                        setLoginPassword('');
                        setError(null);
                      }}
                      className="text-xs font-bold text-[#6B1D2F] dark:text-[#E08B2B] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Voltar para Lista de Contas</span>
                    </button>
                    <span className="text-[11px] font-mono text-[#23121E]/60 dark:text-[#D4C3B3]">
                      Autenticação Obrigatória
                    </span>
                  </div>

                  {/* Cartão do Perfil Selecionado */}
                  <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)]">
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center font-extrabold text-white text-lg shadow-sm shrink-0"
                      style={{ backgroundColor: selectedSupForLogin.avatarColor || '#6B1D2F' }}
                    >
                      {selectedSupForLogin.name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-extrabold text-sm sm:text-base text-[#140C14] dark:text-[#F7EFE5]">
                          {selectedSupForLogin.name}
                        </h3>
                        {selectedSupForLogin.cargo === 'Gestor Logístico' ? (
                          <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-[#6B1D2F] text-white font-bold">
                            Gestor Logístico
                          </span>
                        ) : selectedSupForLogin.role === 'administrador' ? (
                          <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] font-bold border border-[#E08B2B]/40">
                            Administrador
                          </span>
                        ) : (
                          <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-gray-100 dark:bg-white/10 text-[#23121E] dark:text-[#D4C3B3] font-bold">
                            Supervisor
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6B1D2F] dark:text-[#E08B2B] font-bold mt-0.5">
                        {selectedSupForLogin.cargo} • Turno {selectedSupForLogin.turno}
                      </p>
                      <p className="text-[11px] text-[#23121E]/70 dark:text-[#D4C3B3] truncate">
                        {selectedSupForLogin.email}
                      </p>
                    </div>
                  </div>

                  {/* Informação para Conta do Felipe */}
                  {selectedSupForLogin.email.toLowerCase() === MASTER_ADMIN_EMAIL && (
                    <div className="p-3 rounded-xl bg-[#6B1D2F]/10 dark:bg-[#E08B2B]/10 border border-[#6B1D2F]/25 dark:border-[#E08B2B]/25 text-xs text-[#6B1D2F] dark:text-[#E08B2B] flex items-start gap-2">
                      <Shield className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong>Conta Master • Felipe Petra:</strong> Informe a senha da conta de Felipe para ter acesso completo a todas as permissões e ao Painel de Gestor Logístico.
                      </div>
                    </div>
                  )}

                  {/* Formulário de Digitação da Senha */}
                  <form onSubmit={handlePasswordLogin} className="space-y-4 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1.5 flex items-center justify-between">
                        <span>Senha da Conta *:</span>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(selectedSupForLogin.email);
                            setTab('forgotPassword');
                            setError(null);
                          }}
                          className="text-xs text-[#6B1D2F] dark:text-[#E08B2B] hover:underline font-bold cursor-pointer"
                        >
                          Esqueci minha senha
                        </button>
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          placeholder="Digite a senha deste perfil..."
                          value={loginPassword}
                          onChange={e => setLoginPassword(e.target.value)}
                          autoFocus
                          required
                          className="w-full pl-9 pr-10 py-2.5 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] rounded-xl text-xs sm:text-sm font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F] dark:focus:border-[#E08B2B]"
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
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSupForLogin(null);
                          setLoginPassword('');
                        }}
                        className="py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#2C1A2C] dark:hover:bg-[#382238] text-[#140C14] dark:text-[#F7EFE5] text-xs font-bold transition-colors cursor-pointer border border-gray-300 dark:border-white/10"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-[#6B1D2F] hover:bg-[#521322] dark:bg-[#E08B2B] dark:hover:bg-[#C87A24] text-white dark:text-[#140C14] text-xs font-extrabold transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>{loading ? 'Validando Senha...' : 'Entrar no Sistema'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                /* LISTAGEM DE TODAS AS CONTAS DO SISTEMA (CLICAR ABRE O PROMPT DE SENHA) */
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs sm:text-sm font-extrabold text-[#140C14] dark:text-[#F7EFE5] flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B]" />
                        <span>Selecione a sua conta para solicitar a senha:</span>
                      </h3>
                      <p className="text-[11px] text-[#23121E]/70 dark:text-[#D4C3B3]">
                        Nenhum perfil entra sem validação prévia de senha individual.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('register')}
                      className="text-xs text-[#2D8A66] hover:underline font-extrabold flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>+ Criar Perfil</span>
                    </button>
                  </div>

                  <div className="grid gap-2.5">
                    {supervisores.map(sup => {
                      const isCurrent = currentSupervisor?.id === sup.id;
                      const isFelipe = sup.email.toLowerCase() === MASTER_ADMIN_EMAIL;
                      const isGestor = sup.cargo === 'Gestor Logístico';

                      return (
                        <div
                          key={sup.id}
                          onClick={() => {
                            setSelectedSupForLogin(sup);
                            setLoginPassword('');
                            setError(null);
                          }}
                          className={`w-full flex items-center justify-between p-3.5 rounded-xl border transition-all text-left cursor-pointer group ${
                            isCurrent
                              ? 'border-[#2D8A66] bg-[rgba(45,138,102,0.08)] ring-1 ring-[#2D8A66]/50 shadow-sm'
                              : isFelipe
                              ? 'border-[#6B1D2F]/40 dark:border-[#E08B2B]/40 bg-white dark:bg-[#1C0F1C] hover:border-[#6B1D2F] hover:shadow-md'
                              : 'border-[rgba(90,45,60,0.15)] dark:border-[#E6D7C3]/15 bg-white dark:bg-[#160E17] hover:border-[rgba(90,45,60,0.35)] hover:shadow-sm'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-white text-base shadow-xs shrink-0"
                              style={{ backgroundColor: sup.avatarColor || '#6B1D2F' }}
                            >
                              {sup.name.charAt(0)}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs sm:text-sm font-extrabold text-[#140C14] dark:text-[#F4EBE1] truncate">
                                  {sup.name}
                                </span>
                                {isGestor ? (
                                  <span className="text-[9px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded bg-[#6B1D2F] text-white">
                                    Gestor Logístico
                                  </span>
                                ) : sup.role === 'administrador' ? (
                                  <span className="text-[9px] uppercase font-extrabold tracking-wider px-1.5 py-0.2 rounded bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] border border-[#E08B2B]/40">
                                    Administrador
                                  </span>
                                ) : null}
                                {isCurrent && (
                                  <span className="text-[9px] uppercase font-extrabold tracking-wider px-1.5 py-0.2 rounded bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/30">
                                    Conectado
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 text-[11px] text-[#23121E] dark:text-[#E6D7C3] mt-0.5 flex-wrap font-medium">
                                <span className="flex items-center gap-1 text-[#6B1D2F] dark:text-[#E08B2B] font-bold">
                                  <Briefcase className="w-3 h-3 text-[#6B1D2F] dark:text-[#E08B2B]" />
                                  {sup.cargo}
                                </span>
                                <span>•</span>
                                <span className="text-[#140C14] dark:text-[#F7EFE5]">Turno {sup.turno}</span>
                                <span>•</span>
                                <span className="font-mono text-[10px] text-[#23121E]/70 dark:text-[#D4C3B3] truncate">
                                  {sup.email}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="px-3 py-1.5 rounded-lg bg-[#EAE1D5] group-hover:bg-[#6B1D2F] group-hover:text-white dark:bg-[#2C1A2C] dark:group-hover:bg-[#E08B2B] dark:group-hover:text-[#140C14] text-[#140C14] dark:text-[#F7EFE5] font-extrabold text-xs transition-colors flex items-center gap-1.5 border border-black/5">
                              <Lock className="w-3 h-3" />
                              <span>Digitar Senha</span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ABA 2: CRIAR NOVO PERFIL COM SENHA E VALIDAÇÃO DE FUNÇÕES */}
          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] p-4 sm:p-5 rounded-2xl space-y-4 shadow-sm">
                <div className="pb-2 border-b border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.1)]">
                  <h3 className="text-sm font-extrabold text-[#140C14] dark:text-[#F7EFE5] flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#2D8A66]" />
                    <span>Cadastro de Novo Funcionário / Perfil</span>
                  </h3>
                  <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3] mt-0.5">
                    A criação de senha é obrigatória. Cada funcionário possui sua própria credencial.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Nome Completo *:</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type="text"
                        placeholder="Ex: Amanda Silva Santos"
                        value={regName}
                        onChange={e => setRegName(e.target.value)}
                        required
                        className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">E-mail Institucional *:</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type="email"
                        placeholder="colaborador@cdlog.com"
                        value={regEmail}
                        onChange={e => setRegEmail(e.target.value)}
                        required
                        className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>
                </div>

                {/* Seleção de Cargo / Função com Proteção de Nível Superior */}
                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-[#6B1D2F] dark:text-[#E08B2B]" />
                      <span>Função / Cargo no CD:</span>
                    </span>
                    {!(hasAdminAccess || isFelipeLogged) && (
                      <span className="text-[10px] text-amber-700 dark:text-amber-400 font-bold flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Funções superiores exclusivas
                      </span>
                    )}
                  </label>
                  <select
                    value={regCargoSelect}
                    onChange={e => setRegCargoSelect(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F] cursor-pointer"
                  >
                    <optgroup label="Funções Padrão de Funcionários">
                      {STANDARD_CARGOS.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>

                    <optgroup label="Funções de Nível Superior (Exclusivas do Felipe / Master)">
                      {SUPERIOR_ROLES.map(sr => {
                        const canAssign = hasAdminAccess || isFelipeLogged;
                        return (
                          <option
                            key={sr}
                            value={sr}
                            disabled={!canAssign}
                            className={!canAssign ? 'text-gray-400 dark:text-gray-500' : 'font-bold text-[#6B1D2F]'}
                          >
                            {sr} {!canAssign ? '🔒 (Bloqueado - Apenas Felipe)' : '★ (Exclusivo)'}
                          </option>
                        );
                      })}
                    </optgroup>
                  </select>

                  {regCargoSelect === 'Outro...' && (
                    <input
                      type="text"
                      placeholder="Digite o cargo personalizado..."
                      value={regCargoCustom}
                      onChange={e => setRegCargoCustom(e.target.value)}
                      required
                      className="mt-2 w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                    />
                  )}
                </div>

                {/* Turno & Nível */}
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Turno:</label>
                    <select
                      value={regTurno}
                      onChange={e => setRegTurno(e.target.value as any)}
                      className="w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F] cursor-pointer"
                    >
                      <option value="Manhã">Turno Manhã (06h às 14h)</option>
                      <option value="Tarde">Turno Tarde (14h às 22h)</option>
                      <option value="Noite">Turno Noite (22h às 06h)</option>
                      <option value="Geral">Geral / Administrativo</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Papel no Sistema:</label>
                    <select
                      value={regRole}
                      onChange={e => setRegRole(e.target.value as any)}
                      disabled={!(hasAdminAccess || isFelipeLogged)}
                      className="w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F] cursor-pointer disabled:opacity-60"
                    >
                      <option value="supervisor">Supervisor Padrão</option>
                      <option value="administrador">Administrador (Exclusivo)</option>
                    </select>
                  </div>
                </div>

                {/* SENHA E CONFIRMAÇÃO DE SENHA (OBRIGATÓRIAS) */}
                <div className="grid sm:grid-cols-2 gap-3.5 pt-2 border-t border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.1)]">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Criar Senha de Acesso * (Mínimo 4 caracteres):
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        placeholder="Digite a senha..."
                        value={regPassword}
                        onChange={e => setRegPassword(e.target.value)}
                        required
                        minLength={4}
                        className="w-full pl-9 pr-9 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword(!showRegPassword)}
                        className="absolute right-3 top-2.5 text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Confirmar Senha *:
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        placeholder="Confirme a senha..."
                        value={regConfirmPassword}
                        onChange={e => setRegConfirmPassword(e.target.value)}
                        required
                        minLength={4}
                        className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>
                </div>

                {/* Cor do Avatar */}
                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1.5">Cor do Avatar:</label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {AVATAR_COLORS.map(c => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setRegColor(c.hex)}
                        className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                          regColor === c.hex
                            ? 'scale-110 ring-2 ring-[#6B1D2F] dark:ring-[#E08B2B] ring-offset-2 ring-offset-[#FAF6F0] dark:ring-offset-[#1A0E1A] shadow-md'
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
                className="w-full py-3 bg-[#6B1D2F] hover:bg-[#521322] dark:bg-[#E08B2B] dark:hover:bg-[#C87A24] text-white dark:text-[#140C14] font-extrabold text-xs rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>{loading ? 'Cadastrando Perfil...' : 'Criar Perfil com Senha Segura'}</span>
              </button>
            </form>
          )}

          {/* ABA 3: ENTRAR COM E-MAIL E SENHA */}
          {tab === 'login' && (
            <div className="max-w-md mx-auto space-y-4">
              <form onSubmit={handleCustomLogin} className="bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] p-5 rounded-2xl space-y-4 shadow-sm">
                <div>
                  <h3 className="text-sm font-extrabold text-[#140C14] dark:text-[#F7EFE5] flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B]" />
                    <span>Acesso por E-mail Institucional</span>
                  </h3>
                  <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3] mt-0.5">
                    Digite suas credenciais individuais cadastradas.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">E-mail Cadastrado:</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                    <input
                      type="email"
                      placeholder="seu.email@cdlog.com"
                      value={emailInput}
                      onChange={e => setEmailInput(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1 flex items-center justify-between">
                    <span>Senha de Acesso:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(emailInput);
                        setTab('forgotPassword');
                        setError(null);
                      }}
                      className="text-xs text-[#6B1D2F] dark:text-[#E08B2B] hover:underline font-bold cursor-pointer"
                    >
                      Esqueci a senha
                    </button>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                    <input
                      type={showEmailPass ? 'text' : 'password'}
                      placeholder="Sua senha..."
                      value={emailPassInput}
                      onChange={e => setEmailPassInput(e.target.value)}
                      required
                      className="w-full pl-9 pr-10 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmailPass(!showEmailPass)}
                      className="absolute right-3 top-3 text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                    >
                      {showEmailPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[#6B1D2F] hover:bg-[#521322] dark:bg-[#E08B2B] dark:hover:bg-[#C87A24] text-white dark:text-[#140C14] font-extrabold text-xs rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? 'Entrando...' : 'Entrar na Conta'}</span>
                </button>
              </form>
            </div>
          )}

          {/* ABA 4: ALTERAÇÃO DE SENHA PELO USUÁRIO */}
          {tab === 'changePassword' && (
            <div className="max-w-md mx-auto space-y-4">
              {!currentSupervisor ? (
                <div className="p-6 text-center space-y-3 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] rounded-2xl">
                  <Lock className="w-8 h-8 mx-auto text-[#6B1D2F] dark:text-[#E08B2B]" />
                  <h3 className="font-extrabold text-sm text-[#140C14] dark:text-[#F7EFE5]">
                    Nenhum Usuário Conectado
                  </h3>
                  <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3]">
                    Entre primeiro com sua conta para alterar sua senha pessoal.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('quick')}
                    className="px-4 py-2 bg-[#6B1D2F] dark:bg-[#E08B2B] text-white dark:text-[#140C14] font-bold text-xs rounded-xl cursor-pointer"
                  >
                    Ir para Login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleChangePasswordSubmit} className="bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] p-5 rounded-2xl space-y-4 shadow-sm">
                  <div className="pb-2 border-b border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.1)]">
                    <h3 className="text-sm font-extrabold text-[#140C14] dark:text-[#F7EFE5] flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B]" />
                      <span>Alterar Minha Senha</span>
                    </h3>
                    <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3] mt-0.5">
                      Funcionário: <strong>{currentSupervisor.name}</strong> ({currentSupervisor.email})
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Senha Atual *:
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showCpPass ? 'text' : 'password'}
                        placeholder="Digite sua senha atual..."
                        value={cpCurrentPassword}
                        onChange={e => setCpCurrentPassword(e.target.value)}
                        required
                        className="w-full pl-9 pr-10 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCpPass(!showCpPass)}
                        className="absolute right-3 top-3 text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                      >
                        {showCpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Nova Senha * (Mínimo 4 caracteres):
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showCpPass ? 'text' : 'password'}
                        placeholder="Digite sua nova senha..."
                        value={cpNewPassword}
                        onChange={e => setCpNewPassword(e.target.value)}
                        required
                        minLength={4}
                        className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Confirmar Nova Senha *:
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showCpPass ? 'text' : 'password'}
                        placeholder="Confirme sua nova senha..."
                        value={cpConfirmPassword}
                        onChange={e => setCpConfirmPassword(e.target.value)}
                        required
                        minLength={4}
                        className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 bg-[#6B1D2F] hover:bg-[#521322] dark:bg-[#E08B2B] dark:hover:bg-[#C87A24] text-white dark:text-[#140C14] font-extrabold text-xs rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{loading ? 'Salvando...' : 'Salvar Nova Senha'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {/* ABA 5: RECUPERAÇÃO DE SENHA COM VALIDAÇÃO SEGURA */}
          {tab === 'forgotPassword' && (
            <div className="max-w-md mx-auto space-y-4">
              <form onSubmit={handleForgotPasswordSubmit} className="bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] p-5 rounded-2xl space-y-4 shadow-sm">
                <div>
                  <h3 className="text-sm font-extrabold text-[#140C14] dark:text-[#F7EFE5] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[#E08B2B]" />
                    <span>Recuperação Segura de Senha</span>
                  </h3>
                  <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3] mt-0.5">
                    Para proteção do CD, a redefinição de credenciais exige a Chave de Autorização Administrativa (<strong>Vdaxis2018</strong>).
                  </p>
                </div>

                {/* Seleção do Funcionário */}
                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                    Funcionário / E-mail da Conta *:
                  </label>
                  <select
                    value={forgotEmail}
                    onChange={e => setForgotEmail(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F]"
                  >
                    <option value="">-- Selecione o colaborador --</option>
                    {supervisores.map(s => (
                      <option key={s.id} value={s.email}>
                        {s.name} ({s.cargo}) - {s.email}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Validação Segura de Autorização */}
                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                    Chave de Autorização Administrativa (Master) *:
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#E08B2B] absolute left-3 top-3" />
                    <input
                      type="password"
                      placeholder="Chave administrativa (Vdaxis2018)..."
                      value={forgotAdminKey}
                      onChange={e => setForgotAdminKey(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#E08B2B]"
                    />
                  </div>
                </div>

                {/* Nova Senha */}
                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Nova Senha *:
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showForgotPass ? 'text' : 'password'}
                        placeholder="Mínimo 4..."
                        value={forgotNewPassword}
                        onChange={e => setForgotNewPassword(e.target.value)}
                        required
                        minLength={4}
                        className="w-full pl-9 pr-8 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowForgotPass(!showForgotPass)}
                        className="absolute right-2.5 top-2.5 text-[#23121E]/60 dark:text-[#D4C3B3]"
                      >
                        {showForgotPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Confirmar Senha *:
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type={showForgotPass ? 'text' : 'password'}
                        placeholder="Confirme..."
                        value={forgotConfirmPassword}
                        onChange={e => setForgotConfirmPassword(e.target.value)}
                        required
                        minLength={4}
                        className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] font-extrabold text-xs rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{loading ? 'Validando Autorização...' : 'Autorizar e Redefinir Senha'}</span>
                </button>
              </form>
            </div>
          )}

          {/* ABA 6: PAINEL ADMIN (GESTÃO DE PERFIS, CARGOS E PERMISSÕES) */}
          {tab === 'manage' && (
            <div className="space-y-4">
              {!hasAdminAccess ? (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 text-[#6B1D2F] dark:text-[#E08B2B]">
                    <ShieldAlert className="w-5 h-5 shrink-0 text-[#E08B2B]" />
                    <div>
                      <span className="font-extrabold block text-[#140C14] dark:text-[#F7EFE5]">
                        Acesso de Administrador Restrito
                      </span>
                      <span className="text-[#23121E]/80 dark:text-[#D4C3B3]">
                        Para alterar cargos, atribuir funções superiores ou apagar funcionários, insira a Chave Administrativa Oficial (Vdaxis2018).
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setShowAdminUnlockBox(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] font-extrabold whitespace-nowrap transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Liberar com Chave</span>
                  </button>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#2D8A66]" />
                    <span className="font-extrabold text-[#140C14] dark:text-[#F7EFE5]">Autorização Master Ativa:</span>
                    <span className="text-[#23121E]/80 dark:text-[#D4C3B3]">Você possui privilégios para editar, alterar funções e gerenciar permissões.</span>
                  </div>
                  <button
                    onClick={() => setTab('register')}
                    className="px-3.5 py-1.5 bg-[#2D8A66] hover:bg-[#257355] text-white rounded-lg font-extrabold text-xs flex items-center gap-1 transition-colors cursor-pointer shadow-xs"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ Novo Perfil</span>
                  </button>
                </div>
              )}

              {/* Filtro de Busca */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Filtrar por nome, cargo, turno ou e-mail..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                />
              </div>

              {/* Lista de Supervisores */}
              <div className="border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.15)] rounded-xl overflow-hidden bg-white dark:bg-[#1D101D] shadow-sm">
                <div className="divide-y divide-[rgba(90,45,60,0.1)] dark:divide-[rgba(230,215,195,0.1)] max-h-72 overflow-y-auto">
                  {filteredSupervisores.length === 0 ? (
                    <div className="p-8 text-center text-[#23121E]/70 dark:text-[#D4C3B3] text-xs font-bold">
                      Nenhum funcionário encontrado.
                    </div>
                  ) : (
                    filteredSupervisores.map(sup => {
                      const isFelipe = sup.email.toLowerCase() === MASTER_ADMIN_EMAIL;
                      const isGestor = sup.cargo === 'Gestor Logístico';

                      return (
                        <div
                          key={sup.id}
                          className="p-3.5 flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-9 h-9 rounded-xl flex items-center justify-center font-extrabold text-white text-sm shadow-xs shrink-0"
                              style={{ backgroundColor: sup.avatarColor || '#6B1D2F' }}
                            >
                              {sup.name.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-[#140C14] dark:text-[#F7EFE5] text-xs sm:text-sm truncate">
                                  {sup.name}
                                </span>
                                {isGestor ? (
                                  <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-[#6B1D2F] text-white font-extrabold">
                                    Gestor Logístico
                                  </span>
                                ) : sup.role === 'administrador' ? (
                                  <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] font-extrabold border border-[#E08B2B]/30">
                                    Admin
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-[#23121E]/80 dark:text-[#D4C3B3] mt-0.5 font-medium">
                                <span className="text-[#6B1D2F] dark:text-[#E08B2B] font-bold truncate">
                                  {sup.cargo}
                                </span>
                                <span>•</span>
                                <span>Turno {sup.turno}</span>
                                <span>•</span>
                                <span className="font-mono text-[10px] truncate">{sup.email}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleStartEdit(sup)}
                              className="p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/15 text-[#140C14] dark:text-[#F7EFE5] text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer border border-black/5"
                              title="Editar Perfil e Cargo"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Editar</span>
                            </button>

                            {!isFelipe && (
                              <button
                                onClick={() => handleStartDelete(sup)}
                                className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title="Excluir Perfil"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Apagar</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Botão de Limpeza e Reset (Manter Apenas Felipe) */}
              <div className="pt-2 border-t border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowPurgeConfirm(!showPurgeConfirm)}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Manter Apenas Conta Master (Felipe Petra)</span>
                </button>
              </div>

              {/* Caixa de Confirmação de Purge */}
              {showPurgeConfirm && (
                <form onSubmit={handlePurgeAccounts} className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs">
                  <p className="font-bold text-rose-800 dark:text-rose-200">
                    Atenção: Esta ação apagará todas as outras contas criadas e manterá estritamente a conta do Gestor Logístico Felipe Petra.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      placeholder="Chave administrativa (Vdaxis2018)..."
                      value={purgeKeyInput}
                      onChange={e => setPurgeKeyInput(e.target.value)}
                      required
                      className="flex-1 px-3 py-1.5 bg-white dark:bg-[#1A0E1A] border border-rose-500/30 rounded-lg text-xs font-bold text-[#140C14] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs cursor-pointer"
                    >
                      {loading ? 'Limpando...' : 'Confirmar Limpeza'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

        </div>

        {/* MODAL: EDITAR SUPERVISOR */}
        {editingSup && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
            <div className="bg-[#FAF6F0] dark:bg-[#1D101D] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] rounded-2xl w-full max-w-lg shadow-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)]">
                <div className="flex items-center gap-2">
                  <Edit2 className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B]" />
                  <h3 className="font-extrabold text-sm text-[#140C14] dark:text-[#F7EFE5]">
                    Editar Funcionário: {editingSup.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSup(null)}
                  className="p-1 rounded-lg text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-3.5">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Nome:</label>
                    <input
                      type="text"
                      value={editName}
                      onChange={e => setEditName(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">E-mail:</label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={e => setEditEmail(e.target.value)}
                      required
                      disabled={editingSup.email.toLowerCase() === MASTER_ADMIN_EMAIL}
                      className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Cargo / Função:</label>
                  <select
                    value={editCargo}
                    onChange={e => setEditCargo(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white"
                  >
                    <optgroup label="Funções Padrão">
                      {STANDARD_CARGOS.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Funções de Nível Superior">
                      {SUPERIOR_ROLES.map(sr => (
                        <option key={sr} value={sr}>{sr}</option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Turno:</label>
                    <select
                      value={editTurno}
                      onChange={e => setEditTurno(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white"
                    >
                      <option value="Manhã">Manhã</option>
                      <option value="Tarde">Tarde</option>
                      <option value="Noite">Noite</option>
                      <option value="Geral">Geral</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">Papel:</label>
                    <select
                      value={editRole}
                      onChange={e => setEditRole(e.target.value as any)}
                      disabled={editingSup.email.toLowerCase() === MASTER_ADMIN_EMAIL}
                      className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white disabled:opacity-60"
                    >
                      <option value="supervisor">Supervisor</option>
                      <option value="administrador">Administrador</option>
                    </select>
                  </div>
                </div>

                {/* Redefinir Senha do Funcionário (Opcional pelo Admin) */}
                <div className="pt-2 border-t border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.1)]">
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                    Redefinir Senha deste Funcionário (Opcional):
                  </label>
                  <input
                    type="password"
                    placeholder="Digite nova senha para este colaborador..."
                    value={editNewPassword}
                    onChange={e => setEditNewPassword(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)]">
                  <button
                    type="button"
                    onClick={() => setEditingSup(null)}
                    className="px-4 py-2 rounded-lg bg-gray-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2 rounded-lg bg-[#6B1D2F] dark:bg-[#E08B2B] text-white dark:text-[#140C14] text-xs font-extrabold cursor-pointer"
                  >
                    {loading ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: EXCLUSÃO DE FUNCIONÁRIO */}
        {supToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
            <div className="bg-[#FAF6F0] dark:bg-[#231523] border border-rose-500/40 rounded-2xl w-full max-w-md shadow-2xl p-6 space-y-4">
              <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-[#140C14] dark:text-[#F7EFE5]">
                    Apagar Perfil de Funcionário?
                  </h3>
                  <span className="text-xs text-rose-600 dark:text-rose-400">Esta ação é irreversível</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.15)] text-xs space-y-1">
                <p><strong>Nome:</strong> {supToDelete.name}</p>
                <p><strong>Cargo:</strong> {supToDelete.cargo}</p>
                <p><strong>E-mail:</strong> {supToDelete.email}</p>
                <p><strong>Turno:</strong> {supToDelete.turno}</p>
              </div>

              <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3]">
                O funcionário será permanentemente removido da lista de acessos do CD. Os registros históricos efetuados permanecerão preservados.
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-[rgba(90,45,60,0.15)]">
                <button
                  type="button"
                  onClick={() => setSupToDelete(null)}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-gray-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  {loading ? 'Apagando...' : 'Sim, Excluir Perfil'}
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
