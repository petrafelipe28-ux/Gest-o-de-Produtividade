import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/Header';
import { LancamentosView } from './components/LancamentosView';
import { RankingView } from './components/RankingView';
import { BaseGeralView } from './components/BaseGeralView';
import { SeparadoresView } from './components/SeparadoresView';
import { TempoOciosoView } from './components/TempoOciosoView';
import { ToastContainer } from './components/ToastContainer';
import { AuthModal } from './components/AuthModal';
import { FiscalTimingModal } from './components/FiscalTimingModal';
import { NetworkStorageModal } from './components/NetworkStorageModal';
import { SharePointSyncModal } from './components/SharePointSyncModal';
import { FirebaseModal } from './components/FirebaseModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Boxes, Loader2, ShieldAlert } from 'lucide-react';

const MainApp: React.FC = () => {
  const { currentSupervisor, isLoading } = useApp();
  const [activeTab, setActiveTab] = useState<'lancamentos' | 'ranking' | 'base' | 'separadores' | 'tempo_ocioso'>('lancamentos');
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'quick' | 'login' | 'register' | 'manage'>('quick');
  const [isFiscalTimingOpen, setIsFiscalTimingOpen] = useState(false);
  const [isNetworkStorageOpen, setIsNetworkStorageOpen] = useState(false);
  const [isSharePointOpen, setIsSharePointOpen] = useState(false);
  const [isFirebaseOpen, setIsFirebaseOpen] = useState(false);

  const handleOpenAuth = (tab: 'quick' | 'login' | 'register' | 'manage' = 'quick') => {
    setAuthTab(tab);
    setIsAuthOpen(true);
  };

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
      <div className="min-h-screen bg-[#0f131a] flex flex-col items-center justify-center text-slate-100 p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black shadow-xl shadow-amber-500/20 animate-pulse">
            <Boxes className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-bold uppercase tracking-wider text-slate-200">
            CD Logística • Controle de Produtividade
          </h1>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
            <span>Carregando dados sincronizados e verificando base...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f131a] text-slate-100 flex flex-col antialiased">
      {/* Top Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenAuth={handleOpenAuth}
        onOpenFiscalTiming={handleOpenFiscalTiming}
        onOpenNetworkStorage={handleOpenNetworkStorage}
        onOpenSharePoint={handleOpenSharePoint}
        onOpenFirebase={handleOpenFirebase}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {/* Unauthenticated Alert Banner if logged out */}
        {!currentSupervisor && (
          <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3 text-xs text-amber-300">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
              <span>
                Você está em modo de visualização. Conecte-se com seu perfil e cargo de supervisor para realizar lançamentos e operações.
              </span>
            </div>
            <button
              onClick={() => handleOpenAuth('quick')}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold whitespace-nowrap transition-colors"
            >
              Identificar Supervisor
            </button>
          </div>
        )}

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
      <footer className="border-t border-slate-800/80 bg-[#0d1118] py-4 px-4 sm:px-8 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            Centro de Distribuição • Sistema Multiusuário de Produtividade em Tempo Real
          </span>
          <span className="font-mono text-[11px] text-slate-600">
            Versão 3.0
          </span>
        </div>
      </footer>

      {/* Supervisor Auth / Switch Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        initialTab={authTab}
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
