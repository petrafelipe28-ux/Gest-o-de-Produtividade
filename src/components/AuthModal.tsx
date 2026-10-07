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
  initialTab?: 'login' | 'register' | 'manage' | any;
}

const MASTER_ADMIN_EMAIL = 'petrafelipe28@gmail.com';
const ADMIN_MASTER_KEY = 'Vdaxis2018';

// Funções Padrão disponíveis para qualquer colaborador
const STANDARD_CARGOS = [
  'Líder Logístico',
  'Supervisor de Logística',
  'Supervisora de Expedição',
  'Líder Operacional de Logística',
  'Líder de Turno',
  'Coordenador de Armazém e CD',
  'Gerente de Operações / CD',
  'Analista de Produtividade & WMS',
  'Encarregado de Recebimento e Separação',
  'Colaborador',
  'Jovem Aprendiz',
  'Outro...'
];

// Funções de Nível Superior - Exclusivas de Líder/Gestor Logístico e Administrador Geral
const SUPERIOR_ROLES = [
  'Líder Logístico',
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

function getHierarchyLevel(cargo?: string, role?: string, email?: string): number {
  if (email && email.toLowerCase().trim() === MASTER_ADMIN_EMAIL) return 3;
  if (role === 'administrador') return 3;
  if (!cargo) return 1;
  const c = cargo.toLowerCase().trim();
  if (
    c === 'líder logístico' ||
    c === 'lider logistico' ||
    c.includes('lider log') ||
    c.includes('líder log') ||
    c === 'gestor logístico' ||
    c === 'gestor logistico' ||
    c.includes('gestor log') ||
    c === 'administrador geral de operações' ||
    c === 'administrador geral de operacoes'
  ) return 3;
  if (
    c.includes('líder') || 
    c.includes('lider') || 
    c.includes('supervisor') || 
    c.includes('coordenador') || 
    c.includes('gerente')
  ) {
    return 2;
  }
  return 1;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'login'
}) => {
  const {
    supervisores,
    currentSupervisor,
    login,
    registerSupervisor,
    updateSupervisor,
    deleteSupervisor,
    resetPassword,
    resetAccountsToOnlyFelipe
  } = useApp();

  const [tab, setTab] = useState<'login' | 'register' | 'manage'>('login');

  // Login manual com e-mail e senha
  const [emailInput, setEmailInput] = useState('');
  const [emailPassInput, setEmailPassInput] = useState('');
  const [showEmailPass, setShowEmailPass] = useState(false);

  // Elevação administrativa sob demanda
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [showPromptModal, setShowPromptModal] = useState(false);
  const [promptKeyInput, setPromptKeyInput] = useState('');
  const [promptError, setPromptError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // Feedback states
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const isRegisteringRef = React.useRef(false);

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

  // Recovery / Forgot state
  const [showRecoveryDrawer, setShowRecoveryDrawer] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotAdminKey, setForgotAdminKey] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');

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

  // Cálculo de hierarquia e permissões
  const currentHierarchy = currentSupervisor 
    ? getHierarchyLevel(currentSupervisor.cargo, currentSupervisor.role, currentSupervisor.email) 
    : 0;
  const isFelipeLogged = currentSupervisor?.email?.toLowerCase().trim() === MASTER_ADMIN_EMAIL;
  const isLoggedAdmin = currentSupervisor?.role === 'administrador' || isFelipeLogged;
  const hasElevatedHierarchy = isFelipeLogged || isLoggedAdmin || currentHierarchy >= 3;
  const hasAdminElevation = hasElevatedHierarchy || adminUnlocked;
  const canViewSuperiorRoles = hasAdminElevation;

  // Sincroniza estado inicial ao abrir modal
  useEffect(() => {
    if (isOpen) {
      if (initialTab === 'register' || initialTab === 'manage') {
        setTab(initialTab);
      } else {
        setTab('login');
      }
      setError(null);
      setSuccessMsg(null);
      setEmailInput('');
      setEmailPassInput('');
      setShowEmailPass(false);
      setEditingSup(null);
      setSupToDelete(null);
      setShowPromptModal(false);
      setPromptKeyInput('');
      setPromptError(null);
      setPendingAction(null);
      setShowRecoveryDrawer(false);
      setRegPassword('');
      setRegConfirmPassword('');
      setShowPurgeConfirm(false);
      setPurgeKeyInput('');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  // Execução de autorização com Chave Administrativa Mestra (sob demanda)
  const triggerMasterAuth = (actionToPerform: () => void) => {
    if (hasAdminElevation) {
      actionToPerform();
      return;
    }
    setPendingAction(() => actionToPerform);
    setPromptKeyInput('');
    setPromptError(null);
    setShowPromptModal(true);
  };

  const handleConfirmPromptAuth = (e: React.FormEvent) => {
    e.preventDefault();
    setPromptError(null);
    if (promptKeyInput.trim() === ADMIN_MASTER_KEY) {
      setAdminUnlocked(true);
      setShowPromptModal(false);
      setPromptKeyInput('');
      setSuccessMsg('Autorização de nível elevado validada com sucesso.');
      setTimeout(() => setSuccessMsg(null), 3000);
      if (pendingAction) {
        pendingAction();
        setPendingAction(null);
      }
    } else {
      setPromptError('Chave administrativa incorreta. Verifique e tente novamente.');
    }
  };

  // 1. LOGIN COM E-MAIL E SENHA
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) {
      setError('Informe o e-mail cadastrado.');
      return;
    }
    if (!emailPassInput.trim()) {
      setError('Informe a senha cadastrada para acessar.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await login(emailInput.trim(), emailPassInput.trim());
      setSuccessMsg('Autenticado com sucesso!');
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err: any) {
      setError(err?.message || 'Falha ao autenticar. Verifique e-mail e senha.');
    } finally {
      setLoading(false);
    }
  };

  // 2. CADASTRO DE NOVO PERFIL
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegisteringRef.current || loading) return;

    const finalCargo = regCargoSelect === 'Outro...' ? regCargoCustom.trim() : regCargoSelect;
    const cleanName = regName.trim();
    const cleanEmail = regEmail.toLowerCase().trim();
    
    if (!cleanName || !cleanEmail) {
      setError('Nome e e-mail são obrigatórios.');
      return;
    }

    // Pre-validação de colaborador existente por e-mail ou nome idêntico
    const duplicate = supervisores.find(s => 
      s.email.toLowerCase().trim() === cleanEmail || 
      s.name.toLowerCase().trim() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setError(`O colaborador "${duplicate.name}" já está cadastrado no sistema com o e-mail "${duplicate.email}".`);
      return;
    }

    if (!regPassword.trim() || regPassword.trim().length < 4) {
      setError('A senha deve possuir no mínimo 4 caracteres.');
      return;
    }

    if (regPassword.trim() !== regConfirmPassword.trim()) {
      setError('A confirmação de senha não confere com a senha digitada.');
      return;
    }

    // Se tentar atribuir cargo de nível superior sem ter autorização
    const isSuperior = SUPERIOR_ROLES.includes(finalCargo) || regRole === 'administrador';
    if (isSuperior && !hasAdminElevation) {
      triggerMasterAuth(() => {
        executeRegister(finalCargo);
      });
      return;
    }

    executeRegister(finalCargo);
  };

  const executeRegister = async (cargoToSave: string) => {
    if (isRegisteringRef.current) return;
    isRegisteringRef.current = true;
    setError(null);
    setLoading(true);
    try {
      await registerSupervisor({
        name: regName.trim(),
        email: regEmail.toLowerCase().trim(),
        cargo: cargoToSave,
        turno: regTurno,
        avatarColor: regColor,
        role: regRole,
        password: regPassword.trim(),
        confirmPassword: regConfirmPassword.trim(),
        adminKey: hasAdminElevation ? ADMIN_MASTER_KEY : undefined
      });

      setSuccessMsg(`Perfil de ${regName.trim()} criado com sucesso!`);
      setRegName('');
      setRegEmail('');
      setRegCargoCustom('');
      setRegPassword('');
      setRegConfirmPassword('');
      setTimeout(() => {
        setTab('login');
        setSuccessMsg(null);
      }, 1500);
    } catch (err: any) {
      setError(err?.message || 'Falha ao criar perfil.');
    } finally {
      setLoading(false);
      isRegisteringRef.current = false;
    }
  };

  // 3. RECUPERAÇÃO DE SENHA (COM CHAVE ADMINISTRATIVA)
  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      setError('Informe o e-mail da conta para recuperação.');
      return;
    }
    if (forgotAdminKey.trim() !== ADMIN_MASTER_KEY) {
      setError('Chave de autorização administrativa incorreta.');
      return;
    }
    if (!forgotNewPassword.trim() || forgotNewPassword.trim().length < 4) {
      setError('A nova senha deve possuir no mínimo 4 caracteres.');
      return;
    }
    if (forgotNewPassword.trim() !== forgotConfirmPassword.trim()) {
      setError('A confirmação de senha não confere.');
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
      setSuccessMsg('Senha redefinida com sucesso! Você já pode entrar com a nova senha.');
      setShowRecoveryDrawer(false);
      setForgotAdminKey('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setEmailInput(forgotEmail.trim());
      setTab('login');
    } catch (err: any) {
      setError(err?.message || 'Falha ao redefinir senha.');
    } finally {
      setLoading(false);
    }
  };

  // 4. EDIÇÃO DE COLABORADOR
  const handleStartEdit = (sup: Supervisor) => {
    // Verificação de permissão: Funcionários comuns não podem editar colaboradores sem autorização
    if (!hasAdminElevation && currentHierarchy < 2) {
      triggerMasterAuth(() => {
        openEditModal(sup);
      });
      return;
    }

    // Se o alvo for Felipe Petra e quem tenta editar não for o próprio Felipe nem tiver chave master
    const isTargetFelipe = sup.email.toLowerCase().trim() === MASTER_ADMIN_EMAIL;
    if (isTargetFelipe && !isFelipeLogged && !adminUnlocked) {
      triggerMasterAuth(() => {
        openEditModal(sup);
      });
      return;
    }

    openEditModal(sup);
  };

  const openEditModal = (sup: Supervisor) => {
    setEditingSup(sup);
    setEditName(sup.name);
    setEditEmail(sup.email);
    let normCargo = sup.cargo || 'Líder Logístico';
    if (normCargo.toLowerCase().trim() === 'lider logistico') {
      normCargo = 'Líder Logístico';
    }
    setEditCargo(normCargo);
    setEditTurno(sup.turno);
    setEditRole(sup.role || 'supervisor');
    setEditColor(sup.avatarColor || '#6B1D2F');
    setEditNewPassword('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSup) return;

    const isSuperior = SUPERIOR_ROLES.includes(editCargo) || editRole === 'administrador';
    if (isSuperior && !hasAdminElevation) {
      triggerMasterAuth(() => {
        executeSaveEdit();
      });
      return;
    }

    executeSaveEdit();
  };

  const executeSaveEdit = async () => {
    if (!editingSup) return;
    setError(null);
    setLoading(true);
    try {
      await updateSupervisor(editingSup.id, {
        name: editName.trim(),
        email: editEmail.toLowerCase().trim(),
        cargo: editCargo.trim(),
        turno: editTurno,
        role: editRole,
        avatarColor: editColor,
      }, hasAdminElevation ? ADMIN_MASTER_KEY : undefined);

      // Se foi informada nova senha pelo admin
      if (editNewPassword.trim() && editNewPassword.trim().length >= 4) {
        await resetPassword({
          email: editEmail.trim(), 
          adminKey: ADMIN_MASTER_KEY, 
          newPassword: editNewPassword.trim(), 
          confirmNewPassword: editNewPassword.trim()
        });
      }

      setSuccessMsg('Colaborador atualizado com sucesso!');
      setEditingSup(null);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err?.message || 'Falha ao salvar alterações.');
    } finally {
      setLoading(false);
    }
  };

  // 5. EXCLUSÃO DE COLABORADOR
  const handleStartDelete = (sup: Supervisor) => {
    if (sup.email.toLowerCase().trim() === MASTER_ADMIN_EMAIL) {
      setError('A conta de Felipe Petra é a principal do sistema e não pode ser excluída.');
      return;
    }

    if (!hasAdminElevation) {
      triggerMasterAuth(() => {
        setSupToDelete(sup);
      });
      return;
    }
    setSupToDelete(sup);
  };

  const handleConfirmDelete = async () => {
    if (!supToDelete) return;
    setError(null);
    setLoading(true);
    try {
      await deleteSupervisor(
        supToDelete.id, 
        hasAdminElevation ? ADMIN_MASTER_KEY : undefined
      );
      setSuccessMsg(`Perfil de ${supToDelete.name} excluído com sucesso.`);
      setSupToDelete(null);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err?.message || 'Falha ao excluir colaborador.');
    } finally {
      setLoading(false);
    }
  };

  // 6. PURGE / RESET PARA MANTER APENAS FELIPE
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
        
        {/* Header Superior Reestruturado: Foco em Controle de Acesso e Hierarquia */}
        <div className="p-4 sm:p-5 border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] bg-[#F3ECE2] dark:bg-[#231523] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#6B1D2F] dark:bg-[#E08B2B] flex items-center justify-center text-white dark:text-[#140C14] shadow-md shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-[#140C14] dark:text-[#F7EFE5]">
                  Controle de Acesso & Hierarquia Operacional
                </h2>
                {currentSupervisor ? (
                  <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold flex items-center gap-1 border ${
                    currentHierarchy >= 3
                      ? 'bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] border-[#E08B2B]/40'
                      : currentHierarchy === 2
                      ? 'bg-[#2D8A66]/20 text-[#2D8A66] border-[#2D8A66]/30'
                      : 'bg-gray-100 dark:bg-white/10 text-[#23121E]/80 dark:text-[#D4C3B3] border-gray-300 dark:border-white/10'
                  }`}>
                    {currentHierarchy >= 3 && <ShieldCheck className="w-3 h-3 text-[#E08B2B]" />}
                    {currentHierarchy === 2 && <Users className="w-3 h-3 text-[#2D8A66]" />}
                    {currentHierarchy === 1 && <User className="w-3 h-3" />}
                    <span>{currentSupervisor.cargo}</span>
                  </span>
                ) : (
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-gray-100 dark:bg-white/10 text-[#23121E]/80 dark:text-[#D4C3B3] border border-gray-300 dark:border-white/10 font-bold">
                    Acesso Operacional
                  </span>
                )}
              </div>
              <p className="text-xs text-[#23121E]/80 dark:text-[#D4C3B3] font-medium mt-0.5">
                Gerenciamento de credenciais, níveis hierárquicos e permissões operacionais do CD.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentSupervisor && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-[#23121E] dark:text-[#F7EFE5] hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Barra de Abas de Navegação Sucinta (Apenas o essencial: Entrar com E-mail, Criar Perfil e Painel Admin) */}
        <div className="flex border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.2)] bg-[#EFE6DC] dark:bg-[#140C14] text-xs font-bold overflow-x-auto">
          <button
            type="button"
            onClick={() => { setTab('login'); setError(null); }}
            className={`py-3 px-4 border-b-2 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
              tab === 'login'
                ? 'border-[#6B1D2F] dark:border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Entrar com E-mail / Login</span>
          </button>

          <button
            type="button"
            onClick={() => { setTab('register'); setError(null); }}
            className={`py-3 px-4 border-b-2 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
              tab === 'register'
                ? 'border-[#2D8A66] dark:border-[#E08B2B] text-[#2D8A66] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 text-[#2D8A66]" />
            <span className="text-[#2D8A66]">Criar Perfil</span>
          </button>

          <button
            type="button"
            onClick={() => { setTab('manage'); setError(null); setEditingSup(null); }}
            className={`py-3 px-4 border-b-2 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
              tab === 'manage'
                ? 'border-[#6B1D2F] dark:border-[#E08B2B] text-[#6B1D2F] dark:text-[#E08B2B] bg-[#FAF6F0] dark:bg-[#231523] font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#23121E] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Painel Admin & Hierarquia</span>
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

          {/* ABA 1: ENTRAR COM E-MAIL E SENHA */}
          {tab === 'login' && (
            <div className="max-w-md mx-auto space-y-4">
              <form onSubmit={handleLoginSubmit} className="bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] p-5 rounded-2xl space-y-4 shadow-sm">
                <div>
                  <h3 className="text-sm font-extrabold text-[#140C14] dark:text-[#F7EFE5] flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B]" />
                    <span>Autenticação de Acesso</span>
                  </h3>
                  <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3] mt-0.5">
                    Informe seu e-mail institucional e senha para entrar.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                    E-mail Institucional:
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                    <input
                      type="email"
                      placeholder="seu.email@cdlog.com"
                      value={emailInput}
                      onChange={e => setEmailInput(e.target.value)}
                      required
                      autoFocus
                      className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] rounded-xl text-xs sm:text-sm font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F] dark:focus:border-[#E08B2B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1 flex items-center justify-between">
                    <span>Senha de Acesso:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowRecoveryDrawer(!showRecoveryDrawer);
                        setForgotEmail(emailInput);
                        setError(null);
                      }}
                      className="text-[11px] text-[#6B1D2F] dark:text-[#E08B2B] hover:underline font-bold cursor-pointer"
                    >
                      {showRecoveryDrawer ? 'Ocultar recuperação' : 'Esqueceu a senha?'}
                    </button>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                    <input
                      type={showEmailPass ? 'text' : 'password'}
                      placeholder="Digite sua senha..."
                      value={emailPassInput}
                      onChange={e => setEmailPassInput(e.target.value)}
                      required
                      className="w-full pl-9 pr-10 py-2.5 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] rounded-xl text-xs sm:text-sm font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F] dark:focus:border-[#E08B2B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmailPass(!showEmailPass)}
                      className="absolute right-3 top-3 text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                      title={showEmailPass ? 'Ocultar senha' : 'Ver senha'}
                    >
                      {showEmailPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-[#6B1D2F] hover:bg-[#521322] dark:bg-[#E08B2B] dark:hover:bg-[#C87A24] text-white dark:text-[#140C14] font-extrabold text-xs sm:text-sm rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? 'Validando Acesso...' : 'Entrar no Sistema'}</span>
                </button>
              </form>

              {/* Drawer de Recuperação Discreta de Senha com Chave Master */}
              {showRecoveryDrawer && (
                <form onSubmit={handleRecoverySubmit} className="bg-[#FAF6F0] dark:bg-[#231523] border border-[#E08B2B]/30 p-4 rounded-xl space-y-3 animate-in slide-in-from-top duration-200">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#6B1D2F] dark:text-[#E08B2B]">
                    <ShieldAlert className="w-4 h-4 text-[#E08B2B]" />
                    <span>Recuperação com Autorização Administrativa</span>
                  </div>
                  <p className="text-[11px] text-[#23121E]/80 dark:text-[#D4C3B3]">
                    A redefinição de credenciais requer a validação da chave administrativa.
                  </p>
                  <div>
                    <label className="block text-[11px] font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      E-mail da Conta:
                    </label>
                    <input
                      type="email"
                      value={forgotEmail}
                      onChange={e => setForgotEmail(e.target.value)}
                      placeholder="e-mail da conta..."
                      required
                      className="w-full px-3 py-1.5 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Chave de Autorização Administrativa:
                    </label>
                    <input
                      type="password"
                      value={forgotAdminKey}
                      onChange={e => setForgotAdminKey(e.target.value)}
                      placeholder="Digite a chave administrativa..."
                      required
                      className="w-full px-3 py-1.5 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] rounded-lg text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                        Nova Senha:
                      </label>
                      <input
                        type="password"
                        value={forgotNewPassword}
                        onChange={e => setForgotNewPassword(e.target.value)}
                        placeholder="Mínimo 4..."
                        required
                        className="w-full px-3 py-1.5 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                        Confirmar Senha:
                      </label>
                      <input
                        type="password"
                        value={forgotConfirmPassword}
                        onChange={e => setForgotConfirmPassword(e.target.value)}
                        placeholder="Confirme..."
                        required
                        className="w-full px-3 py-1.5 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.2)] rounded-lg text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2 bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] font-bold text-xs rounded-lg transition-colors cursor-pointer"
                  >
                    {loading ? 'Redefinindo...' : 'Autorizar e Redefinir Senha'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* ABA 2: CRIAR NOVO PERFIL */}
          {tab === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-4 max-w-xl mx-auto">
              <div className="bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] p-5 rounded-2xl space-y-4 shadow-sm">
                
                {/* Nome e E-mail */}
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      Nome Completo do Funcionário *:
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type="text"
                        placeholder="Ex: João da Silva"
                        value={regName}
                        onChange={e => setRegName(e.target.value)}
                        required
                        autoFocus
                        className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1">
                      E-mail Institucional *:
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#6B1D2F] dark:text-[#E08B2B] absolute left-3 top-3" />
                      <input
                        type="email"
                        placeholder="nome.sobrenome@cdlog.com"
                        value={regEmail}
                        onChange={e => setRegEmail(e.target.value)}
                        required
                        className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                      />
                    </div>
                  </div>
                </div>

                {/* Seleção de Cargo / Função: Funções Superiores OCULTAS para funcionários comuns */}
                <div>
                  <label className="block text-xs font-bold text-[#140C14] dark:text-[#F7EFE5] mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-[#6B1D2F] dark:text-[#E08B2B]" />
                      <span>Função / Cargo no CD:</span>
                    </span>
                  </label>
                  <select
                    value={regCargoSelect}
                    onChange={e => setRegCargoSelect(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F] cursor-pointer"
                  >
                    <optgroup label="Funções Padrão">
                      {STANDARD_CARGOS.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>

                    {/* Exibe Funções de Nível Superior SOMENTE para usuários de hierarquia elevada */}
                    {canViewSuperiorRoles && (
                      <optgroup label="Funções de Nível Superior (Gestão CD)">
                        {SUPERIOR_ROLES.map(sr => (
                          <option key={sr} value={sr}>
                            ★ {sr} (Nível Superior)
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  {regCargoSelect === 'Outro...' && (
                    <input
                      type="text"
                      placeholder="Digite a função personalizada..."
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
                      disabled={!canViewSuperiorRoles}
                      className="w-full px-3 py-2 bg-[#FAF6F0] dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white focus:outline-none focus:border-[#6B1D2F] cursor-pointer disabled:opacity-60"
                    >
                      <option value="supervisor">Colaborador / Operacional</option>
                      {canViewSuperiorRoles && (
                        <option value="administrador">Administrador Geral</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* SENHA E CONFIRMAÇÃO DE SENHA */}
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

          {/* ABA 3: PAINEL ADMIN & HIERARQUIA (GESTÃO DE COLABORADORES) */}
          {tab === 'manage' && (
            <div className="space-y-4">
              {!hasAdminElevation ? (
                <div className="p-5 rounded-2xl bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.18)] shadow-sm space-y-3">
                  <div className="flex items-center gap-3 text-[#6B1D2F] dark:text-[#E08B2B]">
                    <div className="w-10 h-10 rounded-xl bg-[#E08B2B]/15 text-[#E08B2B] flex items-center justify-center border border-[#E08B2B]/30">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#140C14] dark:text-[#F7EFE5]">
                        Área de Gestão e Hierarquia do CD
                      </h4>
                      <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3]">
                        A edição de colaboradores, cargos e permissões administrativas requer autorização de nível elevado.
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => triggerMasterAuth(() => {})}
                      className="px-4 py-2 rounded-xl bg-[#6B1D2F] dark:bg-[#E08B2B] text-white dark:text-[#140C14] font-bold text-xs flex items-center gap-2 shadow-sm cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Autorizar Acesso Administrativo</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#2D8A66]" />
                    <span className="font-extrabold text-[#140C14] dark:text-[#F7EFE5]">Nível Hierárquico Elevado:</span>
                    <span className="text-[#23121E]/80 dark:text-[#D4C3B3]">Privilégios ativos para gestão de equipe, edição de cargos e controle de acesso.</span>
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

              {/* Lista de Colaboradores e Hierarquia */}
              <div className="border border-[rgba(90,45,60,0.18)] dark:border-[rgba(230,215,195,0.15)] rounded-xl overflow-hidden bg-white dark:bg-[#1D101D] shadow-sm">
                <div className="divide-y divide-[rgba(90,45,60,0.1)] dark:divide-[rgba(230,215,195,0.1)] max-h-72 overflow-y-auto">
                  {filteredSupervisores.length === 0 ? (
                    <div className="p-8 text-center text-[#23121E]/70 dark:text-[#D4C3B3] text-xs font-bold">
                      Nenhum funcionário encontrado.
                    </div>
                  ) : (
                    filteredSupervisores.map(sup => {
                      const isFelipe = sup.email.toLowerCase() === MASTER_ADMIN_EMAIL;
                      const supLevel = getHierarchyLevel(sup.cargo, sup.role, sup.email);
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
                                ) : supLevel >= 3 ? (
                                  <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] font-extrabold border border-[#E08B2B]/30">
                                    Nível Superior
                                  </span>
                                ) : supLevel === 2 ? (
                                  <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-[#2D8A66]/20 text-[#2D8A66] font-bold border border-[#2D8A66]/30">
                                    Liderança
                                  </span>
                                ) : (
                                  <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 font-medium">
                                    Operacional
                                  </span>
                                )}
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
                              type="button"
                              onClick={() => handleStartEdit(sup)}
                              className="p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/15 text-[#140C14] dark:text-[#F7EFE5] text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer border border-black/5"
                              title="Editar Perfil e Cargo"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Editar</span>
                            </button>

                            {!isFelipe && (
                              <button
                                type="button"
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
              {hasAdminElevation && (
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
              )}

              {/* Caixa de Confirmação de Purge */}
              {showPurgeConfirm && (
                <form onSubmit={handlePurgeAccounts} className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs">
                  <p className="font-bold text-rose-800 dark:text-rose-200">
                    Atenção: Esta ação apagará todas as outras contas criadas e manterá estritamente a conta do Gestor Logístico Felipe Petra.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      placeholder="Digite a chave administrativa..."
                      value={purgeKeyInput}
                      onChange={e => setPurgeKeyInput(e.target.value)}
                      required
                      className="flex-1 px-3 py-1.5 bg-white dark:bg-[#1A0E1A] border border-rose-500/30 rounded-lg text-xs font-bold text-[#140C14] dark:text-white placeholder:text-[#887884]"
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

        {/* MODAL: PROMPT DE AUTORIZAÇÃO ADMINISTRATIVA SOB DEMANDA (CHAVE MASTER) */}
        {showPromptModal && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in zoom-in-95">
            <div className="bg-[#FAF6F0] dark:bg-[#1D101D] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.25)] rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)]">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#E08B2B]/20 text-[#E08B2B] flex items-center justify-center">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm text-[#140C14] dark:text-[#F7EFE5]">
                      Autorização Administrativa
                    </h3>
                    <p className="text-[11px] text-[#23121E]/70 dark:text-[#D4C3B3]">
                      Ação protegida por nível hierárquico
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowPromptModal(false);
                    setPendingAction(null);
                    setPromptKeyInput('');
                    setPromptError(null);
                  }}
                  className="p-1 rounded-lg text-[#23121E]/60 dark:text-[#D4C3B3] hover:text-[#140C14] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-[#23121E]/80 dark:text-[#D4C3B3]">
                Esta operação requer privilégios elevados de gestão. Digite a chave administrativa para confirmar a autorização:
              </p>

              {promptError && (
                <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{promptError}</span>
                </div>
              )}

              <form onSubmit={handleConfirmPromptAuth} className="space-y-3">
                <input
                  type="password"
                  placeholder="Digite a chave administrativa..."
                  value={promptKeyInput}
                  onChange={e => setPromptKeyInput(e.target.value)}
                  autoFocus
                  required
                  className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.25)] dark:border-[rgba(230,215,195,0.3)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white placeholder:text-[#887884] focus:outline-none focus:border-[#6B1D2F]"
                />

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPromptModal(false);
                      setPendingAction(null);
                      setPromptKeyInput('');
                      setPromptError(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-[#6B1D2F] dark:bg-[#E08B2B] text-white dark:text-[#140C14] text-xs font-extrabold cursor-pointer"
                  >
                    Confirmar Autorização
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: EDITAR COLABORADOR */}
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
                    {/* Se o cargo atual não constar na lista padrão nem na superior, injeta no início para nunca cair na primeira opção errada */}
                    {editCargo && 
                     !STANDARD_CARGOS.includes(editCargo) && 
                     !SUPERIOR_ROLES.includes(editCargo) && (
                      <option value={editCargo}>{editCargo}</option>
                    )}

                    {/* Funções de nível superior sempre visíveis quando o colaborador editado tem função superior ou há privilégio */}
                    {(canViewSuperiorRoles || SUPERIOR_ROLES.includes(editCargo)) && (
                      <optgroup label="Funções de Nível Superior (Gestão CD)">
                        {SUPERIOR_ROLES.map(sr => (
                          <option key={sr} value={sr}>★ {sr} (Nível Superior)</option>
                        ))}
                      </optgroup>
                    )}

                    <optgroup label="Funções Padrão">
                      {STANDARD_CARGOS.filter(c => c !== 'Líder Logístico').map(c => (
                        <option key={c} value={c}>{c}</option>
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
                      disabled={editingSup.email.toLowerCase() === MASTER_ADMIN_EMAIL || !canViewSuperiorRoles}
                      className="w-full px-3 py-2 bg-white dark:bg-[#231523] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] rounded-lg text-xs font-semibold text-[#140C14] dark:text-white disabled:opacity-60"
                    >
                      <option value="supervisor">Colaborador / Operacional</option>
                      {canViewSuperiorRoles && (
                        <option value="administrador">Administrador Geral</option>
                      )}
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
                  <h3 className="font-extrabold text-sm sm:text-base text-[#140C14] dark:text-[#F7EFE5]">
                    Confirmar Exclusão de Perfil
                  </h3>
                  <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3]">
                    Esta ação removerá permanentemente o acesso deste colaborador.
                  </p>
                </div>
              </div>

              <div className="p-3 bg-white dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] rounded-xl text-xs space-y-1">
                <p><strong>Nome:</strong> {supToDelete.name}</p>
                <p><strong>E-mail:</strong> {supToDelete.email}</p>
                <p><strong>Cargo:</strong> {supToDelete.cargo} ({supToDelete.turno})</p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupToDelete(null)}
                  className="px-4 py-2 rounded-xl bg-gray-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  {loading ? 'Excluindo...' : 'Confirmar e Excluir'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
