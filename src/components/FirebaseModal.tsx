import React, { useState, useEffect } from 'react';
import {
  Cloud,
  Database,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  FileSpreadsheet,
  Download,
  Server,
  Layers,
  ShieldCheck,
  ExternalLink,
  Info
} from 'lucide-react';
import { useApp } from '../context/AppContext';

interface FirebaseStatusData {
  connected: boolean;
  projectId: string;
  firestoreDatabaseId: string;
  lastSync: string;
  counts: {
    lancamentos: number;
    separadores: number;
    caixas_base: number;
    supervisores: number;
    tempos_ociosos: number;
  };
}

interface FirebaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FirebaseModal: React.FC<FirebaseModalProps> = ({ isOpen, onClose }) => {
  const { refreshAll } = useApp();
  const [status, setStatus] = useState<FirebaseStatusData | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/firebase/status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch (err) {
      console.error('Erro ao buscar status do Firebase:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchStatus();
    }
  }, [isOpen]);

  const handleForceSync = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/firebase/sync', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setStatus(data.status);
        await refreshAll();
        setSyncMessage('✅ Sincronização com o Firebase Firestore realizada com sucesso!');
        setTimeout(() => setSyncMessage(null), 4000);
      } else {
        setSyncMessage('⚠️ Falha ao sincronizar com o Firebase.');
      }
    } catch (err) {
      setSyncMessage('⚠️ Erro de conexão com o servidor.');
    } finally {
      setSyncing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
      <div className="relative w-full max-w-2xl bg-[#141721] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-950/60 to-[#121620] border-b border-amber-500/20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shadow-md">
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <span>Banco de Dados Oficial: Google Firebase Firestore</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  Conectado na Nuvem
                </span>
              </h2>
              <p className="text-xs text-zinc-400">
                100% dos dados, bipagens individuais e em lote são gravados diretamente no Firebase Firestore
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Important Notice regarding Console database ID */}
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-xs uppercase tracking-wider">
              <Info className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Como encontrar seus dados no Console do Firebase:</span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              O seu banco de dados na nuvem utiliza o identificador nomeado:
            </p>
            <div className="p-2.5 rounded-lg bg-[#0e111a] border border-amber-500/40 text-amber-300 font-mono text-xs font-bold break-all select-all flex items-center justify-between gap-2">
              <span>{status?.firestoreDatabaseId || 'ai-studio-gestodeprodutivi-f82e1769-4593-4d66-9c93-c678cbafc099'}</span>
            </div>
            <p className="text-[11px] text-zinc-400">
              💡 <strong>Dica Importante:</strong> Ao abrir o Firebase Console em <em>Firestore Database</em>, caso veja a tela vazia, clique no menu seletor de bancos no topo da tela e selecione o banco <strong>ai-studio-gestodeprodutivi-...</strong> em vez de <em>(default)</em>! Todos os dados estão gravados neste banco nomeado.
            </p>
          </div>

          {/* Counts Grid */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Documentos Gravados no Firebase Firestore:
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-[#181d29] border border-zinc-800 flex flex-col">
                <span className="text-xs text-zinc-400">Lançamentos / Bipagens</span>
                <span className="text-2xl font-bold font-mono text-amber-400 mt-1">
                  {status?.counts.lancamentos ?? '...'}
                </span>
                <span className="text-[10px] text-zinc-500 mt-0.5">coleção: lancamentos</span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#181d29] border border-zinc-800 flex flex-col">
                <span className="text-xs text-zinc-400">Separadores Ativos</span>
                <span className="text-2xl font-bold font-mono text-emerald-400 mt-1">
                  {status?.counts.separadores ?? '...'}
                </span>
                <span className="text-[10px] text-zinc-500 mt-0.5">coleção: separadores</span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#181d29] border border-zinc-800 flex flex-col">
                <span className="text-xs text-zinc-400">Caixas Base (Expedição)</span>
                <span className="text-2xl font-bold font-mono text-sky-400 mt-1">
                  {status?.counts.caixas_base ?? '...'}
                </span>
                <span className="text-[10px] text-zinc-500 mt-0.5">coleção: caixas_base</span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#181d29] border border-zinc-800 flex flex-col">
                <span className="text-xs text-zinc-400">Supervisores Cadastrados</span>
                <span className="text-2xl font-bold font-mono text-purple-400 mt-1">
                  {status?.counts.supervisores ?? '...'}
                </span>
                <span className="text-[10px] text-zinc-500 mt-0.5">coleção: supervisores</span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#181d29] border border-zinc-800 flex flex-col col-span-2 sm:col-span-2">
                <span className="text-xs text-zinc-400">Tempos Ociosos / Pausas</span>
                <span className="text-2xl font-bold font-mono text-rose-400 mt-1">
                  {status?.counts.tempos_ociosos ?? '...'}
                </span>
                <span className="text-[10px] text-zinc-500 mt-0.5">coleção: tempos_ociosos</span>
              </div>
            </div>
          </div>

          {/* Sync notification message */}
          {syncMessage && (
            <div className="p-3 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{syncMessage}</span>
            </div>
          )}

          {/* Actions */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800">
            <a
              href="/api/network-storage/download-excel"
              download="EXPEDICAO_BASE_COMPLETA.xlsx"
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Baixar Planilha Excel Oficial (.xlsx)</span>
            </a>

            <button
              onClick={handleForceSync}
              disabled={syncing}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-2 shadow-md shadow-amber-500/20 disabled:opacity-50 transition-colors cursor-pointer ml-auto"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Sincronizando...' : 'Sincronizar Agora com Firebase'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
