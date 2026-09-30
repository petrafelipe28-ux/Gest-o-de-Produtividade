import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { PetraLogo } from './PetraLogo';
import {
  Boxes,
  Trophy,
  Database,
  Users,
  Radio,
  Clock,
  RotateCcw,
  User,
  ChevronDown,
  LogOut,
  Shield,
  Layers,
  Sparkles,
  Briefcase,
  Settings2,
  UserPlus,
  UserCheck,
  HardDrive,
  Timer,
  ClockAlert,
  Cloud,
  Sun,
  Moon,
  LogIn,
  KeyRound
} from 'lucide-react';
import { formatTimeSP } from '../utils/dateUtils';

interface HeaderProps {
  activeTab: 'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso';
  setActiveTab: (tab: 'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso') => void;
  onOpenAuth: (tab?: 'quick' | 'login' | 'register' | 'manage' | 'changePassword' | 'forgotPassword') => void;
  onOpenFiscalTiming?: () => void;
  onOpenNetworkStorage?: () => void;
  onOpenSharePoint?: () => void;
  onOpenFirebase?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  onOpenAuth,
  onOpenFiscalTiming,
  onOpenNetworkStorage,
  onOpenSharePoint,
  onOpenFirebase
}) => {
  const {
    currentSupervisor,
    logout,
    isConnected,
    onlineSupervisores,
    lancamentos,
    caixasBase,
    totalCaixasBase,
    separadores,
    temposOciosos,
    resetDemoSeeds,
    theme,
    toggleTheme
  } = useApp();

  const [currentTime, setCurrentTime] = useState<string>('');
  const [showMenu, setShowMenu] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Update clock every second
  useEffect(() => {
    const update = () => {
      setCurrentTime(formatTimeSP(new Date()));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleResetSeeds = async () => {
    if (window.confirm('Deseja restaurar a base de demonstração inicial com 22 separadores e caixas de exemplo?')) {
      setResetting(true);
      try {
        await resetDemoSeeds();
      } catch (err) {
        console.error(err);
      } finally {
        setResetting(false);
        setShowMenu(false);
      }
    }
  };

  // Count launches made today
  const todayStr = new Date().toISOString().split('T')[0];
  const launchesTodayCount = lancamentos.filter(l => l.data.startsWith(todayStr)).length;
  const activePickersCount = separadores.filter(s => s.ativo).length;

  return (
    <header className="bg-[#140C14] border-b border-[rgba(230,215,195,0.15)] sticky top-0 z-40 shadow-lg shadow-black/30">
      {/* Top Banner / System Status */}
      <div className="px-4 lg:px-8 py-2.5 border-b border-[rgba(230,215,195,0.12)] flex items-center justify-between gap-3 text-xs bg-[#140C14]">
        <div className="flex items-center gap-2.5">
          {/* Logo Oficial do Grupo Petra e Identificação CD LOGÍSTICA */}
          <PetraLogo size={32} className="shadow-md" />
          <div className="flex items-center gap-1.5 font-sans">
            <span className="font-extrabold tracking-wider text-[#F7EFE5] uppercase text-sm">
              CD LOGÍSTICA
            </span>
            <span className="text-[#D4C3B3]/40 font-light select-none">|</span>
            <span className="text-xs sm:text-sm font-semibold tracking-wide text-[#D4C3B3]">
              Grupo Petra
            </span>
          </div>
        </div>

        {/* Right side status indicators: Nuvem, Tema e Supervisores Online */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Theme Toggle Button (Light / Dark) */}
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#231523] hover:bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] text-[#F7EFE5] shadow-sm transition-all cursor-pointer"
            title={theme === 'dark' ? 'Alternar para Modo Claro (Identidade Grupo Petra)' : 'Alternar para Modo Escuro (Vinho & Ouro)'}
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#E08B2B]" />
                <span className="text-[11px] font-medium hidden sm:inline">Modo Claro</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#B5660D]" />
                <span className="text-[11px] font-medium hidden sm:inline">Modo Escuro</span>
              </>
            )}
          </button>

          {/* Cloud Firestore Status Button */}
          <button
            type="button"
            onClick={onOpenFirebase}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#231523] hover:bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] text-[#F7EFE5] shadow-sm transition-all cursor-pointer"
            title="Clique para ver detalhes do banco de dados Google Cloud Firebase Firestore"
          >
            <Cloud className="w-3.5 h-3.5 text-[#E08B2B]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#2D8A66] animate-pulse"></span>
            <span className="text-[11px] font-medium text-[#F7EFE5] hidden sm:inline">Nuvem</span>
          </button>

          {/* Live Multi-user Presence Indicator / Login Button */}
          <div className="relative">
            {currentSupervisor ? (
              <button
                type="button"
                onClick={() => setShowMenu(!showMenu)}
                className="flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#231523] hover:bg-[#2C1A2C] border border-[rgba(230,215,195,0.15)] text-[#F7EFE5] transition-all cursor-pointer shadow-sm"
                title={`${currentSupervisor.name} - Clique para opções`}
              >
                <span className="relative flex h-2 w-2">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      isConnected ? 'bg-[#2D8A66]' : 'bg-[#C57B30]'
                    }`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      isConnected ? 'bg-[#2D8A66]' : 'bg-[#C57B30]'
                    }`}
                  />
                </span>
                <span className="text-[11px] text-[#F7EFE5]">
                  {isConnected
                    ? `${Math.max(1, onlineSupervisores.length)} Supervisor${
                        onlineSupervisores.length > 1 ? 'es' : ''
                      } Online`
                    : 'Reconectando...'}
                </span>
                <span className="text-[10px] text-[#D4C3B3] font-normal border-l border-[rgba(230,215,195,0.15)] pl-1.5 ml-0.5 max-w-[100px] truncate hidden sm:inline-block">
                  {currentSupervisor.name.split(' ')[0]}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] border border-[rgba(230,215,195,0.3)] transition-all cursor-pointer shadow-sm"
                title="Entrar com conta Google / E-mail de supervisor"
              >
                <LogIn className="w-3.5 h-3.5 text-[#140C14]" />
                <span>Entrar no Sistema</span>
              </button>
            )}

            {showMenu && currentSupervisor && (
              <div className="supervisor-menu-dropdown absolute right-0 mt-2 w-64 rounded-xl shadow-2xl py-1.5 text-xs z-50 animate-in fade-in zoom-in-95 backdrop-blur-md border border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)]">
                <div className="px-3 py-2 border-b border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.12)]">
                  <p className="font-bold text-[#140C14] dark:text-[#F7EFE5]">{currentSupervisor.name}</p>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#6B1D2F] dark:text-[#E08B2B] font-semibold">
                    <Briefcase className="w-3 h-3" />
                    <span>{currentSupervisor.cargo || 'Supervisor de Operações'}</span>
                  </div>
                  <p className="text-[10px] text-[#23121E]/70 dark:text-[#D4C3B3] truncate mt-0.5">{currentSupervisor.email}</p>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                    <span className="px-1.5 py-0.5 rounded bg-[rgba(215,198,180,0.4)] dark:bg-[#1A0E1A] text-[#23121E] dark:text-[#F7EFE5] border border-[rgba(90,45,60,0.1)] dark:border-[rgba(230,215,195,0.15)]">
                      Turno {currentSupervisor.turno}
                    </span>
                    {currentSupervisor.role === 'administrador' ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#D48C38]/20 text-[#6B1D2F] dark:text-[#D48C38] border border-[#D48C38]/30 font-semibold">
                        Administrador
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-[rgba(215,198,180,0.2)] dark:bg-[#1F131F] text-[#23121E]/80 dark:text-[#E6D7C3]/70 border border-[rgba(90,45,60,0.1)] dark:border-[#E6D7C3]/10">
                        Supervisor
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onOpenAuth('quick');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#23121E] dark:text-[#E6D7C3] cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-[#E08B2B]" />
                  <span>Alternar Supervisor</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onOpenAuth('changePassword');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#23121E] dark:text-[#E6D7C3] cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#E08B2B]" />
                  <span>Alterar Minha Senha</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onOpenAuth('register');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#2D8A66] cursor-pointer font-medium"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Criar Nova Conta / Perfil</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onOpenAuth('manage');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#23121E] dark:text-[#E6D7C3] font-semibold cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5 text-[#E08B2B]" />
                  <span>Painel Admin (Perfis & Cargos)</span>
                </button>

                {onOpenFiscalTiming && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onOpenFiscalTiming();
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#23121E] dark:text-[#E6D7C3] cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#E08B2B]" />
                    <span>Timing de Exportação Fiscal</span>
                  </button>
                )}

                {onOpenNetworkStorage && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onOpenNetworkStorage();
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#2D8A66] font-semibold cursor-pointer"
                  >
                    <HardDrive className="w-3.5 h-3.5 text-[#2D8A66]" />
                    <span>Servidor de Rede (Unidade F:)</span>
                  </button>
                )}

                <div className="my-1 border-t border-[rgba(90,45,60,0.1)] dark:border-[#E6D7C3]/10" />

                <button
                  type="button"
                  onClick={handleResetSeeds}
                  disabled={resetting}
                  className="w-full text-left px-3 py-2 hover:bg-[rgba(215,198,180,0.45)] dark:hover:bg-[#2B1B2B] flex items-center gap-2 text-[#23121E]/80 dark:text-[#E6D7C3]/70 text-xs cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#E08B2B]" />
                  <span>{resetting ? 'Restaurando...' : 'Restaurar Dados Exemplo'}</span>
                </button>

                <div className="my-1 border-t border-[rgba(90,45,60,0.1)] dark:border-[#E6D7C3]/10" />

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    logout();
                    onOpenAuth('quick');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[rgba(158,59,77,0.15)] dark:hover:bg-[#9E3B4D]/20 flex items-center gap-2 text-[#9E3B4D] cursor-pointer font-medium"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#9E3B4D]" />
                  <span>Desconectar</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="px-4 lg:px-8 flex items-center justify-between overflow-x-auto scrollbar-none bg-[#F3ECE2] dark:bg-[#1D101D]">
        <nav className="flex space-x-1 sm:space-x-2 py-2">
          {/* Tab 1: Lançamentos */}
          <button
            onClick={() => setActiveTab('lancamentos')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'lancamentos'
                ? 'nav-tab-active shadow-sm font-bold border'
                : 'text-[#23121E] dark:text-[#F7EFE5] hover:text-[#23121E] dark:hover:text-[#F7EFE5] hover:bg-[rgba(90,45,60,0.06)] dark:hover:bg-[#231523]'
            }`}
          >
            <Boxes className="w-4 h-4" />
            <span>Lançamentos</span>
            <span
              className={`nav-badge text-[11px] font-mono px-1.5 py-0.5 rounded ${
                activeTab === 'lancamentos'
                  ? 'font-bold'
                  : 'bg-white/60 dark:bg-[#231523] text-[#23121E] dark:text-[#E08B2B] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)] font-semibold'
              }`}
            >
              {launchesTodayCount} hoje
            </span>
          </button>

          {/* Tab 2: Ranking */}
          <button
            onClick={() => setActiveTab('ranking')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'ranking'
                ? 'nav-tab-active shadow-sm font-bold border'
                : 'text-[#23121E] dark:text-[#F7EFE5] hover:text-[#23121E] dark:hover:text-[#F7EFE5] hover:bg-[rgba(90,45,60,0.06)] dark:hover:bg-[#231523]'
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>Ranking & Desempenho</span>
            <span
              className={`nav-badge text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                activeTab === 'ranking'
                  ? 'font-bold'
                  : 'bg-[#2D8A66]/15 dark:bg-[#231523] text-[#2D8A66] border border-[#2D8A66]/30 dark:border-[rgba(230,215,195,0.15)] font-bold'
              }`}
            >
              Fórmula Excel
            </span>
          </button>

          {/* Tab 3: Base Geral */}
          <button
            onClick={() => setActiveTab('base')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'base'
                ? 'nav-tab-active shadow-sm font-bold border'
                : 'text-[#23121E] dark:text-[#F7EFE5] hover:text-[#23121E] dark:hover:text-[#F7EFE5] hover:bg-[rgba(90,45,60,0.06)] dark:hover:bg-[#231523]'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Base Geral de Caixas</span>
            <span
              className={`nav-badge text-[11px] font-mono px-1.5 py-0.5 rounded ${
                activeTab === 'base'
                  ? 'font-bold'
                  : 'bg-white/60 dark:bg-[#231523] text-[#23121E] dark:text-[#F7EFE5] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)] font-semibold'
              }`}
            >
              {(totalCaixasBase || 12056).toLocaleString('pt-BR')}
            </span>
          </button>

          {/* Tab 4: Separadores */}
          <button
            onClick={() => setActiveTab('separadores')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'separadores'
                ? 'nav-tab-active shadow-sm font-bold border'
                : 'text-[#23121E] dark:text-[#F7EFE5] hover:text-[#23121E] dark:hover:text-[#F7EFE5] hover:bg-[rgba(90,45,60,0.06)] dark:hover:bg-[#231523]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Separadores</span>
            <span
              className={`nav-badge text-[11px] font-mono px-1.5 py-0.5 rounded ${
                activeTab === 'separadores'
                  ? 'font-bold'
                  : 'bg-white/60 dark:bg-[#231523] text-[#23121E] dark:text-[#F7EFE5] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)] font-semibold'
              }`}
            >
              {activePickersCount} ativos
            </span>
          </button>

          {/* Tab 5: Tempo Ocioso */}
          <button
            onClick={() => setActiveTab('tempo_ocioso')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'tempo_ocioso'
                ? 'nav-tab-active shadow-sm font-bold border'
                : 'text-[#23121E] dark:text-[#F7EFE5] hover:text-[#23121E] dark:hover:text-[#F7EFE5] hover:bg-[rgba(90,45,60,0.06)] dark:hover:bg-[#231523]'
            }`}
          >
            <Timer className="w-4 h-4" />
            <span>Tempo Ocioso & Almoço</span>
            {(() => {
              const activePauses = (temposOciosos || []).filter(t => t.status === 'em_andamento').length;
              return (
                <span
                  className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                    activeTab === 'tempo_ocioso'
                      ? 'bg-white/20 dark:bg-[#140C14]/20 text-white dark:text-[#140C14] font-bold'
                      : activePauses > 0
                        ? 'bg-[#C57B30]/20 text-[#E08B2B] border border-[#C57B30]/40 font-bold animate-pulse'
                        : 'bg-white/60 dark:bg-[#231523] text-[#23121E]/80 dark:text-[#D4C3B3] border border-[rgba(90,45,60,0.12)] dark:border-[rgba(230,215,195,0.15)] font-semibold'
                  }`}
                >
                  {activePauses > 0 ? `${activePauses} em pausa` : '0 em pausa'}
                </span>
              );
            })()}
          </button>
        </nav>
      </div>
    </header>
  );
};
