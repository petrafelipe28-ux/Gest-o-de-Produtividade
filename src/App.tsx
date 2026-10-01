import React, { useState, useEffect } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/Header';
import { LancamentosView } from './components/LancamentosView';
import { RankingView } from './components/RankingView';
import { BaseGeralView } from './components/BaseGeralView';
import { SeparadoresView } from './components/SeparadoresView';
import { TempoOciosoView } from './components/TempoOciosoView';
import { ToastContainer } from './components/ToastContainer';
import { AuthModal } from './components/AuthModal';
import { SwitchAccountModal } from './components/SwitchAccountModal';
import { FiscalTimingModal } from './components/FiscalTimingModal';
import { NetworkStorageModal } from './components/NetworkStorageModal';
import { SharePointSyncModal } from './components/SharePointSyncModal';
import { FirebaseModal } from './components/FirebaseModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PetraLogo } from './components/PetraLogo';
import { Loader2 } from 'lucide-react';

const MainApp: React.FC = () => {
  const { currentSupervisor, isLoading } = useApp();
  const [activeTab, setActiveTab] = useState<'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso'>('lancamentos');
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'manage'>('login');
  const [isSwitchAccountOpen, setIsSwitchAccountOpen] = useState(false);
  const [isFiscalTimingOpen, setIsFiscalTimingOpen] = useState(false);
  const [isNetworkStorageOpen, setIsNetworkStorageOpen] = useState(false);
  const [isSharePointOpen, setIsSharePointOpen] = useState(false);
  const [isFirebaseOpen, setIsFirebaseOpen] = useState(false);

  const handleOpenAuth = (tab: 'login' | 'register' | 'manage' | any = 'login') => {
    setAuthTab(tab === 'register' || tab === 'manage' ? tab : 'login');
    setIsAuthOpen(true);
  };

  // Se o usuário não estiver autenticado, exibe automaticamente o modal de autenticação por e-mail e senha
  useEffect(() => {
    if (!isLoading && !currentSupervisor) {
      setAuthTab('login');
      setIsAuthOpen(true);
    }
  }, [isLoading, currentSupervisor]);

  const handleOpenFiscalTiming = () => {
    setIsFiscalTimingOpen(true);
  };

  const handleOpenNetworkStorage = () => {
    setIsNetworkStorageOpen(true);
  };

  const handleOpenSharePoint = () => {
    setIsSharePointOpen(true);
  };

  const handleOpenFirebase = () => {
    setIsFirebaseOpen(true);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#140C14] flex flex-col items-center justify-center text-[#F7EFE5] p-4">
        <div className="flex flex-col items-center gap-4">
          <PetraLogo size={56} className="shadow-2xl animate-pulse" />
          <h1 className="text-lg font-bold uppercase tracking-wider text-[#F7EFE5]">
            CD LOGÍSTICA | Grupo Petra
          </h1>
          <div className="flex items-center gap-2 text-xs text-[#D4C3B3]">
            <Loader2 className="w-4 h-4 text-[#E08B2B] animate-spin" />
            <span>Sincronizando ambiente operacional e verificando base...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#140C14] text-[#F7EFE5] flex flex-col antialiased selection:bg-[#E08B2B]/30 selection:text-[#F7EFE5]">
      {/* Top Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenAuth={handleOpenAuth}
        onOpenSwitchAccount={() => setIsSwitchAccountOpen(true)}
        onOpenFiscalTiming={handleOpenFiscalTiming}
        onOpenNetworkStorage={handleOpenNetworkStorage}
        onOpenSharePoint={handleOpenSharePoint}
        onOpenFirebase={handleOpenFirebase}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {/* View Routing with Error Boundary */}
        <ErrorBoundary>
          {activeTab === 'lancamentos' && (
            <LancamentosView
              onOpenFiscalTiming={handleOpenFiscalTiming}
              onOpenFirebase={handleOpenFirebase}
            />
          )}
          {activeTab === 'ranking' && <RankingView />}
          {activeTab === 'base' && <BaseGeralView />}
          {activeTab === 'separadores' && <SeparadoresView />}
          {activeTab === 'tempo_ocioso' && <TempoOciosoView />}
        </ErrorBoundary>
      </main>

      {/* Footer */}
      <footer className="border-t border-[rgba(230,215,195,0.15)] bg-[#140C14] py-4 px-4 sm:px-8 text-center text-xs text-[#D4C3B3]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-medium">
            CD LOGÍSTICA • Grupo Petra — Sistema de Produtividade em Tempo Real
          </span>
          <span className="font-mono text-[11px] text-[#D4C3B3]/60">
            Identidade Grupo Petra • Alto Contraste
          </span>
        </div>
      </footer>

      {/* Supervisor Auth / Admin Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        initialTab={authTab}
      />

      {/* Switch Account Modal (Simple, dedicated account switcher) */}
      <SwitchAccountModal
        isOpen={isSwitchAccountOpen}
        onClose={() => setIsSwitchAccountOpen(false)}
      />

      {/* Timing Fiscal (CFOP) Export Modal */}
      <FiscalTimingModal
        isOpen={isFiscalTimingOpen}
        onClose={() => setIsFiscalTimingOpen(false)}
      />

      {/* Network Storage (F:\ Server) Modal */}
      <NetworkStorageModal
        isOpen={isNetworkStorageOpen}
        onClose={() => setIsNetworkStorageOpen(false)}
      />

      {/* SharePoint / Power Automate Sync Modal */}
      <SharePointSyncModal
        isOpen={isSharePointOpen}
        onClose={() => setIsSharePointOpen(false)}
      />

      {/* Firebase Cloud Firestore Modal */}
      <FirebaseModal
        isOpen={isFirebaseOpen}
        onClose={() => setIsFirebaseOpen(false)}
      />

      {/* Real-time multi-user live notifications */}
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <MainApp />
      </AppProvider>
    </ErrorBoundary>
  );
}
