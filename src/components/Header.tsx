import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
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
  Cloud
} from 'lucide-react';
import { formatTimeSP } from '../utils/dateUtils';

interface HeaderProps {
  activeTab: 'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso';
  setActiveTab: (tab: 'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso') => void;
  onOpenAuth: (tab?: 'quick' | 'login' | 'register' | 'manage') => void;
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
    resetDemoSeeds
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
    <header className="bg-[#121620] border-b border-slate-800 sticky top-0 z-40 shadow-xl">
      {/* Top Banner / System Status */}
      <div className="px-4 lg:px-8 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs bg-[#0d111a]">
        <div className="flex items-center gap-3">
          {/* Logo & Brand */}
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-amber-500 text-slate-950 flex items-center justify-center font-black shadow-md shadow-amber-500/20">
              <Boxes className="w-4 h-4" />
            </div>
            <div>
              <span className="font-extrabold tracking-wider text-slate-100 uppercase text-sm">
                CD LOGÍSTICA
              </span>
              <span className="ml-2 text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-amber-400 border border-slate-700">
                PRODUTIVIDADE V3.0
              </span>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-slate-500 pl-3 border-l border-slate-800">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span className="font-mono text-slate-300 font-medium">{currentTime}</span>
          </div>
        </div>

        {/* Right side status indicators */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Cloud Firestore Status Button */}
          <button
            onClick={onOpenFirebase}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 shadow-sm transition-all cursor-pointer"
            title="Clique para ver detalhes do banco de dados Google Cloud Firebase Firestore"
          >
            <Cloud className="w-3.5 h-3.5 text-amber-400" />
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-[11px] font-medium hidden xs:inline">Firebase Firestore</span>
          </button>

          {/* Live Multi-user Presence Indicator */}
          <div
            className={`flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all ${
              isConnected
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
            }`}
            title="Conexão multiusuário em tempo real via Server-Sent Events"
          >
            <span className="relative flex h-2 w-2">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  isConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  isConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </span>
            <span className="text-[11px]">
              {isConnected
                ? `${Math.max(1, onlineSupervisores.length)} Supervisor${
                    onlineSupervisores.length > 1 ? 'es' : ''
                  } Online`
                : 'Reconectando...'}
            </span>
          </div>

          {/* Fiscal Timing Quick Button */}
          {onOpenFiscalTiming && (
            <button
              onClick={onOpenFiscalTiming}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/30 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              title="Configurar timing de exportação dos dados fiscais (CFOP)"
            >
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Timing Fiscal (CFOP)</span>
            </button>
          )}

          {/* Network Storage (F:\ Server) Button */}
          {onOpenNetworkStorage && (
            <button
              onClick={onOpenNetworkStorage}
              className="px-2.5 py-1 rounded-lg bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border border-emerald-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              title="Servidor de Rede da Empresa (F:\ / \\serverapd\publica)"
            >
              <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Servidor Rede (F:)</span>
            </button>
          )}

          {/* SharePoint / Power Automate Button */}
          {onOpenSharePoint && (
            <button
              onClick={onOpenSharePoint}
              className="px-2.5 py-1 rounded-lg bg-sky-950/40 hover:bg-sky-900/50 text-sky-300 border border-sky-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              title="Sincronização com SharePoint / Power Automate"
            >
              <Cloud className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">SharePoint / Nuvem</span>
            </button>
          )}

          {/* Supervisor Profile & Switcher */}
          {currentSupervisor ? (
            <div className="relative">
              <button
                onClick={() => setShowMenu(!showMenu)}
                className="flex items-center gap-2 py-1 px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-slate-200 transition-colors text-xs"
              >
                <div
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold text-slate-900 shadow-sm"
                  style={{ backgroundColor: currentSupervisor.avatarColor || '#f59e0b' }}
                >
                  {currentSupervisor.name.charAt(0)}
                </div>
                <div className="flex flex-col text-left">
                  <span className="font-bold text-slate-100 max-w-[120px] sm:max-w-[160px] truncate leading-tight">
                    {currentSupervisor.name}
                  </span>
                  <span className="text-[10px] text-slate-400 truncate hidden sm:inline-block leading-tight">
                    {currentSupervisor.cargo || 'Supervisor'}
                  </span>
                </div>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 hidden md:inline-block">
                  Turno {currentSupervisor.turno}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {showMenu && (
                <div className="absolute right-0 mt-2 w-64 bg-[#161c28] border border-slate-700 rounded-xl shadow-2xl py-1.5 text-xs text-slate-300 z-50 animate-in fade-in zoom-in-95">
                  <div className="px-3 py-2 border-b border-slate-800">
                    <p className="font-bold text-slate-100">{currentSupervisor.name}</p>
                    <div className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-400 font-medium">
                      <Briefcase className="w-3 h-3" />
                      <span>{currentSupervisor.cargo || 'Supervisor de Operações'}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">{currentSupervisor.email}</p>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                      <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 border border-slate-700">
                        Turno {currentSupervisor.turno}
                      </span>
                      {currentSupervisor.role === 'administrador' ? (
                        <span className="px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-semibold">
                          Administrador
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">
                          Supervisor
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onOpenAuth('quick');
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center gap-2 text-slate-200"
                  >
                    <User className="w-3.5 h-3.5 text-amber-400" />
                    <span>Alternar Supervisor</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onOpenAuth('manage');
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center gap-2 text-purple-300 font-semibold"
                  >
                    <Settings2 className="w-3.5 h-3.5 text-purple-400" />
                    <span>Painel Admin (Perfis & Cargos)</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onOpenAuth('register');
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center gap-2 text-emerald-400"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Novo Cadastro com Cargo</span>
                  </button>

                  {onOpenFiscalTiming && (
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        onOpenFiscalTiming();
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center gap-2 text-sky-300"
                    >
                      <Clock className="w-3.5 h-3.5 text-sky-400" />
                      <span>Timing de Exportação Fiscal</span>
                    </button>
                  )}

                  {onOpenNetworkStorage && (
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        onOpenNetworkStorage();
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center gap-2 text-emerald-400 font-semibold"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      <span>Servidor de Rede (Unidade F:)</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    onClick={handleResetSeeds}
                    disabled={resetting}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center gap-2 text-slate-300 text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                    <span>{resetting ? 'Restaurando...' : 'Restaurar Dados Exemplo'}</span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    onClick={() => {
                      setShowMenu(false);
                      logout();
                      onOpenAuth('quick');
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-red-500/10 flex items-center gap-2 text-red-400"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Desconectar</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => onOpenAuth('quick')}
              className="py-1.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-sm transition-colors flex items-center gap-1.5"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Identificar Supervisor</span>
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="px-4 lg:px-8 flex items-center justify-between overflow-x-auto scrollbar-none">
        <nav className="flex space-x-1 sm:space-x-2 py-2">
          {/* Tab 1: Lançamentos */}
          <button
            onClick={() => setActiveTab('lancamentos')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'lancamentos'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Boxes className="w-4 h-4" />
            <span>Lançamentos</span>
            <span
              className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                activeTab === 'lancamentos'
                  ? 'bg-slate-950/30 text-slate-950'
                  : 'bg-slate-800 text-amber-400 border border-slate-700'
              }`}
            >
              {launchesTodayCount} hoje
            </span>
          </button>

          {/* Tab 2: Ranking */}
          <button
            onClick={() => setActiveTab('ranking')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'ranking'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>Ranking & Desempenho</span>
            <span
              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                activeTab === 'ranking'
                  ? 'bg-slate-950/30 text-slate-950'
                  : 'bg-slate-800 text-emerald-400 border border-slate-700'
              }`}
            >
              Fórmula Excel
            </span>
          </button>

          {/* Tab 3: Base Geral */}
          <button
            onClick={() => setActiveTab('base')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'base'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Base Geral de Caixas</span>
            <span
              className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                activeTab === 'base'
                  ? 'bg-slate-950/30 text-slate-950'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {(totalCaixasBase || 12056).toLocaleString('pt-BR')}
            </span>
          </button>

          {/* Tab 4: Separadores */}
          <button
            onClick={() => setActiveTab('separadores')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'separadores'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Separadores</span>
            <span
              className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                activeTab === 'separadores'
                  ? 'bg-slate-950/30 text-slate-950'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {activePickersCount} ativos
            </span>
          </button>

          {/* Tab 5: Tempo Ocioso (Ao lado de colaboradores/separadores) */}
          <button
            onClick={() => setActiveTab('tempo_ocioso')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              activeTab === 'tempo_ocioso'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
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
                      ? 'bg-slate-950/30 text-slate-950'
                      : activePauses > 0
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold animate-pulse'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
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
