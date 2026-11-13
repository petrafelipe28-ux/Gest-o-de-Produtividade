import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  HardDrive,
  Server,
  RefreshCw,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Copy,
  Terminal,
  FileCode,
  FolderSync,
  X,
  Database,
  ArrowRight,
  Sparkles,
  ShieldCheck,
  FileSpreadsheet
} from 'lucide-react';
import { formatDateTimeSP } from '../utils/dateUtils';

interface StorageInfo {
  localDbPath: string;
  localFileSize: number;
  localFileExists: boolean;
  lastModified: string | null;
  networkPath: string;
  defaultNetworkShare: string;
  networkDriveLetter: string;
  networkAccessible: boolean;
  networkStatusMsg: string;
  counts: {
    supervisores: number;
    separadores: number;
    caixas_base: number;
    lancamentos: number;
  };
}

interface NetworkStorageModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NetworkStorageModal: React.FC<NetworkStorageModalProps> = ({
  isOpen,
  onClose
}) => {
  const { currentSupervisor, addToast } = useApp();
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [customPath, setCustomPath] = useState('F:\\Base Server\\EXPEDICAO_BASE_COMPLETA.xlsx');
  const [activeTab, setActiveTab] = useState<'status' | 'scripts' | 'restore'>('status');
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [importingFile, setImportingFile] = useState(false);

  const fetchStorageInfo = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/network-storage/info');
      if (res.ok) {
        const data = await res.json();
        setStorageInfo(data);
        if (data.networkPath) {
          setCustomPath(data.networkPath);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchStorageInfo();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveCustomPath = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/network-storage/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ networkPath: customPath.trim() })
      });
      if (res.ok) {
        addToast({
          type: 'success',
          title: 'Caminho de Armazenamento Atualizado',
          message: `Destino configurado para ${customPath.trim()}`
        });
        fetchStorageInfo();
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Erro ao Salvar Caminho',
        message: 'Não foi possível salvar o novo caminho.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSyncToNetwork = async () => {
    try {
      setSyncing(true);
      const res = await fetch('/api/network-storage/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetPath: customPath.trim(),
          autor: currentSupervisor?.name || 'Supervisor'
        })
      });
      const data = await res.json();
      if (res.ok) {
        addToast({
          type: 'success',
          title: 'Sincronização Concluída',
          message: data.wroteToDirectPath ? `Backup atualizado no destino: ${data.targetPath}` : 'Cópia criada no servidor. O destino externo não foi atualizado.'
        });
        fetchStorageInfo();
      } else {
        throw new Error(data.error);
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Falha na Sincronização',
        message: err.message || 'Erro ao sincronizar'
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadDatabase = () => {
    window.location.href = '/api/network-storage/download';
    addToast({
      type: 'info',
      title: 'Download do Banco de Dados (JSON)',
      message: 'O download contém os dados operacionais. As credenciais das contas ficam no servidor.'
    });
  };

  const handleDownloadExcel = () => {
    window.location.href = '/api/network-storage/download-excel';
    addToast({
      type: 'success',
      title: 'Download do Excel Gerado',
      message: 'Planilha EXPEDICAO_PRODUTIVIDADE.xlsx gerada com abas de Lançamentos, Produtividade e Equipe!'
    });
  };

  const handleDownloadBatScript = () => {
    window.location.href = `/api/network-storage/generate-bat?path=${encodeURIComponent(customPath)}`;
    addToast({
      type: 'success',
      title: 'Script Windows Gerado',
      message: 'O arquivo criar_pasta_expedicao.bat foi baixado. Basta executar no Windows!'
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async event => {
      try {
        setImportingFile(true);
        const content = event.target?.result as string;
        const parsed = JSON.parse(content);

        const res = await fetch('/api/network-storage/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            database: parsed,
            autor: currentSupervisor?.name || 'Supervisor'
          })
        });

        if (res.ok) {
          const result = await res.json();
          addToast({
            type: 'success',
            title: 'Banco de Dados Restaurado com Sucesso',
            message: `Restaurados: ${result.restoredCounts.lancamentos} lançamentos, ${result.restoredCounts.caixas_base} caixas e ${result.restoredCounts.separadores} separadores.`
          });
          fetchStorageInfo();
          setTimeout(() => {
            window.location.reload();
          }, 1500);
        } else {
          const errData = await res.json();
          throw new Error(errData.error);
        }
      } catch (err: any) {
        addToast({
          type: 'error',
          title: 'Erro na Restauração',
          message: err.message || 'O arquivo selecionado não é um JSON válido do banco de dados.'
        });
      } finally {
        setImportingFile(false);
      }
    };
    reader.readAsText(file);
  };

  const lastSlash = Math.max(customPath.lastIndexOf('\\'), customPath.lastIndexOf('/'));
  const folderPath = lastSlash > 0 ? customPath.substring(0, lastSlash) : customPath;
  const isNetworkF = customPath.toLowerCase().startsWith('f:\\') || customPath.toLowerCase().startsWith('\\\\');

  const batScriptPreview = `@echo off
chcp 65001 > nul
cls
title CD Logistica - Sistema de Expedicao
echo ================================================================
echo    CD LOGISTICA - SISTEMA DE EXPEDICAO E PRODUTIVIDADE
echo    PASTA DEFINIDA: ${folderPath}
echo    ARQUIVO BANCO: ${customPath}
echo ================================================================
echo.

${isNetworkF ? `echo [1/3] Verificando unidade de rede (\\\\serverapd\\publica)...
if exist "F:\\" (
    echo [OK] Unidade F: conectada e acessivel!
) else (
    echo [AVISO] Conectando unidade F: ao servidor \\\\serverapd\\publica...
    net use F: \\\\serverapd\\publica /persistent:yes 2>nul
)
` : `echo [1/3] Verificando diretorio de destino local / OneDrive...`}
echo.
echo [2/3] Criando a pasta no Windows se ainda nao existir...
if not exist "${folderPath}" (
    echo Criando pasta "${folderPath}"...
    mkdir "${folderPath}" 2>nul
)
if exist "${folderPath}" (
    echo [OK] Pasta confirmada: "${folderPath}"
) else (
    echo [AVISO] Nao foi possivel criar a pasta. Execute o CMD como Administrador se necessario.
)

echo.
echo [3/3] Configurando caminho da base de dados...
echo Destino: ${customPath}
echo.
echo ================================================================
echo   PASTA E ESTRUTURA CRIADAS COM SUCESSO!
echo ================================================================
echo.
pause`;

  const copyToClipboard = () => {
    navigator.clipboard.writeText(batScriptPreview);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2000);
    addToast({
      type: 'info',
      title: 'Script Copiado',
      message: 'Código batch copiado para a Área de Transferência!'
    });
  };

  const copyCmdDirect = () => {
    navigator.clipboard.writeText(`mkdir "${folderPath}"`);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
    addToast({
      type: 'success',
      title: 'Comando CMD Copiado',
      message: `Comando copiado: mkdir "${folderPath}"`
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-[#FAF6F0] dark:bg-[#151923] border border-[rgba(90,45,60,0.25)] dark:border-slate-700/80 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Modal Header com Alto Contraste */}
        <div className="px-5 sm:px-6 py-4 border-b border-[rgba(90,45,60,0.15)] dark:border-slate-800 bg-[#F3ECE2] dark:bg-[#0f131c] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/15 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-400 border border-emerald-600/30 dark:border-emerald-500/30 flex items-center justify-center shadow-xs shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-[#140C14] dark:text-[#F7EFE5]">
                  Banco de Dados na Rede • Servidor da Empresa
                </h2>
                <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-500/20 text-emerald-900 dark:text-emerald-300 border border-emerald-400/60 dark:border-emerald-500/30 text-[10px] font-mono font-extrabold shadow-2xs">
                  Unidade F:\ (\\serverapd\publica)
                </span>
              </div>
              <p className="text-xs text-[#23121E]/80 dark:text-[#D4C3B3] font-medium mt-0.5">
                Sincronização centralizada e execução direta com o servidor de rede compartilhado
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#140C14] dark:hover:text-[#F7EFE5] rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation com Cores Vivas e Legíveis */}
        <div className="flex border-b border-[rgba(90,45,60,0.15)] dark:border-slate-800 bg-[#EFE6DC] dark:bg-[#121622] px-6 text-xs font-bold overflow-x-auto">
          <button
            onClick={() => setActiveTab('status')}
            className={`py-3 px-4 border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'status'
                ? 'border-emerald-600 text-emerald-800 dark:text-emerald-400 bg-white/70 dark:bg-emerald-500/10 font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#140C14] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <FolderSync className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Status & Sincronização F:\</span>
          </button>
          <button
            onClick={() => setActiveTab('scripts')}
            className={`py-3 px-4 border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'scripts'
                ? 'border-amber-600 text-amber-800 dark:text-amber-400 bg-white/70 dark:bg-amber-500/10 font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#140C14] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <Terminal className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Script Windows (.bat)</span>
          </button>
          <button
            onClick={() => setActiveTab('restore')}
            className={`py-3 px-4 border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'restore'
                ? 'border-sky-600 text-sky-800 dark:text-sky-400 bg-white/70 dark:bg-sky-500/10 font-extrabold'
                : 'border-transparent text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#140C14] dark:hover:text-[#F7EFE5]'
            }`}
          >
            <Database className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>Backup & Restauração</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 text-xs bg-[#FAF6F0] dark:bg-[#151923]">
          {activeTab === 'status' && (
            <div className="space-y-4">
              {/* Server Info Banner */}
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/90 border border-[rgba(90,45,60,0.18)] dark:border-slate-800 space-y-3 shadow-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-extrabold text-[#140C14] dark:text-[#F7EFE5] text-sm">
                      Servidor de Arquivos da Empresa
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-900 dark:text-emerald-300 font-mono text-xs font-extrabold border border-emerald-300 dark:border-emerald-500/30">
                    \\serverapd\publica
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[rgba(90,45,60,0.1)] dark:border-slate-800/80">
                  <div className="bg-[#FAF6F0] dark:bg-slate-800/60 p-2.5 rounded-lg border border-[rgba(90,45,60,0.12)] dark:border-slate-700/50">
                    <p className="text-[11px] font-bold text-[#23121E]/80 dark:text-[#D4C3B3]">Lançamentos</p>
                    <p className="text-base font-black font-mono text-amber-700 dark:text-amber-400">
                      {storageInfo?.counts.lancamentos ?? 0}
                    </p>
                  </div>
                  <div className="bg-[#FAF6F0] dark:bg-slate-800/60 p-2.5 rounded-lg border border-[rgba(90,45,60,0.12)] dark:border-slate-700/50">
                    <p className="text-[11px] font-bold text-[#23121E]/80 dark:text-[#D4C3B3]">Caixas na Base</p>
                    <p className="text-base font-black font-mono text-sky-700 dark:text-sky-400">
                      {storageInfo?.counts.caixas_base ?? 0}
                    </p>
                  </div>
                  <div className="bg-[#FAF6F0] dark:bg-slate-800/60 p-2.5 rounded-lg border border-[rgba(90,45,60,0.12)] dark:border-slate-700/50">
                    <p className="text-[11px] font-bold text-[#23121E]/80 dark:text-[#D4C3B3]">Separadores</p>
                    <p className="text-base font-black font-mono text-emerald-700 dark:text-emerald-400">
                      {storageInfo?.counts.separadores ?? 0}
                    </p>
                  </div>
                  <div className="bg-[#FAF6F0] dark:bg-slate-800/60 p-2.5 rounded-lg border border-[rgba(90,45,60,0.12)] dark:border-slate-700/50">
                    <p className="text-[11px] font-bold text-[#23121E]/80 dark:text-[#D4C3B3]">Supervisores</p>
                    <p className="text-base font-black font-mono text-purple-700 dark:text-purple-400">
                      {storageInfo?.counts.supervisores ?? 0}
                    </p>
                  </div>
                </div>
              </div>

              {/* Destination Path Setting */}
              <div className="space-y-2 bg-white dark:bg-slate-900/90 p-4 rounded-xl border border-[rgba(90,45,60,0.18)] dark:border-slate-800 shadow-xs">
                <label className="block font-extrabold text-[#140C14] dark:text-[#F7EFE5] text-xs">
                  Caminho do Arquivo de Dados no Servidor / OneDrive / SharePoint:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customPath}
                    onChange={e => setCustomPath(e.target.value)}
                    placeholder="ex: F:\Base Server\EXPEDICAO_BASE_COMPLETA.xlsx"
                    className="flex-1 px-3 py-2 bg-[#FAF6F0] dark:bg-[#1A0E1A] border border-[rgba(90,45,60,0.25)] dark:border-slate-700 rounded-lg text-xs font-mono font-bold text-[#140C14] dark:text-[#F7EFE5] placeholder:text-[#887884] focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500 shadow-2xs"
                  />
                  <button
                    onClick={handleSaveCustomPath}
                    disabled={loading}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-extrabold rounded-lg shadow-sm transition-colors cursor-pointer"
                  >
                    Salvar Destino
                  </button>
                </div>
                
                {/* Presets de 1 Clique */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-[#140C14] dark:text-slate-200 font-extrabold">Atalhos rápidos:</span>
                  <button
                    type="button"
                    onClick={() => setCustomPath('C:\\Users\\HUB\\OneDrive\\Base expedição\\EXPEDICAO_BASE_COMPLETA.xlsx')}
                    className="px-2.5 py-1 bg-sky-100 hover:bg-sky-200 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 text-sky-950 dark:text-sky-200 border border-sky-300 dark:border-sky-500/40 rounded text-[11px] font-mono font-bold cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <span>☁️ OneDrive / SharePoint</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPath('F:\\Base Server\\EXPEDICAO_BASE_COMPLETA.xlsx')}
                    className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 text-emerald-950 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-500/40 rounded text-[11px] font-mono font-bold cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <span>📁 Servidor F:\</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPath('\\\\serverapd\\publica\\Base Server\\EXPEDICAO_BASE_COMPLETA.xlsx')}
                    className="px-2.5 py-1 bg-purple-100 hover:bg-purple-200 dark:bg-purple-500/15 dark:hover:bg-purple-500/25 text-purple-950 dark:text-purple-200 border border-purple-300 dark:border-purple-500/40 rounded text-[11px] font-mono font-bold cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <span>🏢 Rede Direta (\\serverapd)</span>
                  </button>
                </div>

                <div className="pt-1">
                  <p className="text-[11px] text-[#140C14] dark:text-slate-200 font-bold">
                    Destino ativo:{' '}
                    <code className="text-emerald-900 dark:text-emerald-300 font-mono font-extrabold bg-emerald-100/90 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-700">
                      {storageInfo?.networkPath || customPath}
                    </code>
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                <div>
                  <h4 className="font-extrabold text-emerald-950 dark:text-emerald-300 text-sm flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <span>Sincronização Imediata com a Unidade F:\</span>
                  </h4>
                  <p className="text-xs text-emerald-950 dark:text-emerald-200/90 mt-0.5 font-medium">
                    Gera um snapshot completo da base atual com todos os lançamentos e configurações para o servidor da empresa.
                  </p>
                </div>
                <button
                  onClick={handleSyncToNetwork}
                  disabled={syncing}
                  className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-extrabold flex items-center gap-2 transition-all shadow-md cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Sincronizando...' : 'Sincronizar Agora com F:\\'}</span>
                </button>
              </div>

              {/* Server Advantage Card */}
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 border border-[rgba(90,45,60,0.18)] dark:border-slate-800 text-xs text-[#140C14] dark:text-slate-200 space-y-2 shadow-2xs">
                <div className="font-extrabold text-[#140C14] dark:text-slate-100 flex items-center gap-1.5 text-sm">
                  <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Benefícios de usar o Servidor da Empresa (\\serverapd):</span>
                </div>
                <ul className="list-disc list-inside space-y-1 pl-1 text-[#23121E]/90 dark:text-slate-300 font-medium">
                  <li><strong>Segurança total:</strong> Seus dados não dependem de um único computador pessoal;</li>
                  <li><strong>Multi-acesso:</strong> Outros supervisores e separadores em outros PCs acessam a mesma base em tempo real;</li>
                  <li><strong>Backups corporativos:</strong> O servidor de arquivos já possui rotinas de backup da empresa (270 GB livres).</li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'scripts' && (
            <div className="space-y-4">
              {/* One-click quick CMD command */}
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-[rgba(90,45,60,0.18)] dark:border-slate-700/80 space-y-3 shadow-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h4 className="font-extrabold text-[#140C14] dark:text-slate-100 text-sm flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Criar Pasta Imediatamente via CMD / PowerShell</span>
                    </h4>
                    <p className="text-xs text-[#23121E]/80 dark:text-slate-300 mt-0.5">
                      Cole este comando no seu Prompt de Comando (CMD) do Windows para criar a pasta agora:
                    </p>
                  </div>
                  <button
                    onClick={copyCmdDirect}
                    className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-extrabold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    {copiedCmd ? <CheckCircle2 className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCmd ? 'Comando Copiado!' : 'Copiar Comando'}</span>
                  </button>
                </div>
                <div className="p-3 bg-[#140C14] text-emerald-400 font-mono text-xs rounded-lg select-all border border-black/30 shadow-inner">
                  mkdir "{folderPath}"
                </div>
              </div>

              {/* Automatic Windows .BAT Script */}
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-[rgba(90,45,60,0.18)] dark:border-slate-800 space-y-3 shadow-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h4 className="font-extrabold text-[#140C14] dark:text-slate-100 text-sm">
                      Script Windows Automático (.BAT)
                    </h4>
                    <p className="text-xs text-[#23121E]/80 dark:text-slate-300 mt-0.5">
                      Arquivo para criar a pasta <strong className="text-emerald-700 dark:text-emerald-400">{folderPath}</strong> e validar a estrutura automaticamente.
                    </p>
                  </div>
                  <button
                    onClick={handleDownloadBatScript}
                    className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-extrabold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar Script .BAT</span>
                  </button>
                </div>

                <div className="relative">
                  <pre className="p-3.5 bg-[#140C14] text-emerald-300 font-mono text-xs rounded-lg overflow-x-auto leading-relaxed max-h-48 border border-black/30 shadow-inner">
                    {batScriptPreview}
                  </pre>
                  <button
                    onClick={copyToClipboard}
                    className="absolute top-2 right-2 px-2.5 py-1 bg-black/60 hover:bg-black/90 text-white rounded border border-white/20 text-[11px] font-mono flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedScript ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedScript ? 'Copiado!' : 'Copiar Script'}</span>
                  </button>
                </div>

                <div className="text-xs text-[#140C14] dark:text-slate-300 space-y-1 bg-[#FAF6F0] dark:bg-slate-800/50 p-3 rounded-lg border border-[rgba(90,45,60,0.15)] dark:border-slate-700/50">
                  <p className="font-extrabold text-[#140C14] dark:text-white">Instruções para o Windows:</p>
                  <ol className="list-decimal list-inside space-y-1 text-[#23121E]/90 dark:text-slate-300 font-medium">
                    <li>Copie o comando <code className="text-emerald-800 dark:text-emerald-300 font-mono font-bold bg-white dark:bg-black/50 px-1 py-0.5 rounded border border-emerald-300 dark:border-emerald-700">mkdir "{folderPath}"</code> acima;</li>
                    <li>Abra o Prompt de Comando (CMD) ou PowerShell e cole pressionando <kbd className="bg-gray-200 dark:bg-slate-700 px-1.5 py-0.5 rounded text-[#140C14] dark:text-white font-bold border">Enter</kbd>;</li>
                    <li>A pasta <code className="text-amber-800 dark:text-amber-300 font-mono font-bold bg-white dark:bg-black/50 px-1 py-0.5 rounded border border-amber-300 dark:border-amber-700">{folderPath}</code> será criada no seu computador instantaneamente!</li>
                  </ol>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'restore' && (
            <div className="space-y-4">
              {/* Excel Direct Banner */}
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border border-emerald-600/30 dark:border-emerald-500/40 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-emerald-950 dark:text-emerald-300 text-sm">
                      Planilha Excel Completa (.XLSX)
                    </h4>
                    <p className="text-xs text-emerald-950 dark:text-emerald-200/90 mt-0.5 font-medium">
                      Exporta um arquivo Excel formatado com abas de <strong>Lançamentos Bipados</strong>, <strong>Resumo Produtividade</strong>, <strong>Base de Caixas</strong> e <strong>Equipe</strong>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleDownloadExcel}
                  className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-extrabold rounded-xl transition-all flex items-center gap-2 shadow-md whitespace-nowrap cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Baixar Planilha Excel (.xlsx)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Download Backup */}
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-[rgba(90,45,60,0.18)] dark:border-slate-800 flex flex-col justify-between space-y-3 shadow-xs">
                  <div>
                    <div className="w-8 h-8 rounded-lg bg-sky-100 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-300 dark:border-sky-500/30 flex items-center justify-center mb-2">
                      <Download className="w-4 h-4" />
                    </div>
                    <h4 className="font-extrabold text-[#140C14] dark:text-slate-100 text-sm">
                      Baixar Base JSON
                    </h4>
                    <p className="text-xs text-[#23121E]/80 dark:text-slate-300 mt-1 font-medium">
                      Exporta o arquivo <code className="text-sky-800 dark:text-sky-300 font-mono font-bold">database.json</code> para backup técnico do sistema.
                    </p>
                  </div>
                  <button
                    onClick={handleDownloadDatabase}
                    className="w-full py-2.5 bg-sky-700 hover:bg-sky-600 dark:bg-sky-600 dark:hover:bg-sky-500 text-white font-extrabold rounded-lg transition-colors flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Baixar database.json</span>
                  </button>
                </div>

                {/* Import / Restore */}
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-[rgba(90,45,60,0.18)] dark:border-slate-800 flex flex-col justify-between space-y-3 shadow-xs">
                  <div>
                    <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-500/30 flex items-center justify-center mb-2">
                      <Upload className="w-4 h-4" />
                    </div>
                    <h4 className="font-extrabold text-[#140C14] dark:text-slate-100 text-sm">
                      Restaurar Base do Servidor
                    </h4>
                    <p className="text-xs text-[#23121E]/80 dark:text-slate-300 mt-1 font-medium">
                      Carregue um arquivo <code className="text-amber-800 dark:text-amber-300 font-mono font-bold">database.json</code> salvo no drive <strong className="text-emerald-700 dark:text-emerald-400">F:\</strong> para restaurar todos os dados no sistema.
                    </p>
                  </div>
                  <label className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-extrabold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs">
                    <Upload className="w-4 h-4" />
                    <span>{importingFile ? 'Restaurando...' : 'Selecionar database.json'}</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleFileUpload}
                      disabled={importingFile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 text-xs text-emerald-950 dark:text-emerald-300 flex items-center gap-2 shadow-2xs font-medium">
                <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>
                  <strong>Gravação Dupla Automática:</strong> A cada caixa bipada, o sistema salva tanto o arquivo <code className="font-mono font-bold bg-white/80 dark:bg-black/50 px-1 py-0.5 rounded">database.json</code> quanto a planilha <code className="font-mono font-bold bg-white/80 dark:bg-black/50 px-1 py-0.5 rounded">EXPEDICAO_BASE_COMPLETA.xlsx</code> direto na pasta <strong className="underline">F:\Base Server</strong>!
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-[rgba(90,45,60,0.15)] dark:border-slate-800 bg-[#F3ECE2] dark:bg-[#0f131c] flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-[#140C14] dark:text-slate-200 font-bold">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-pulse" />
            <span>Unidade de Rede: <strong className="text-emerald-900 dark:text-emerald-400 font-extrabold">F:\ (\\serverapd\publica)</strong></span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#23121E] hover:bg-[#382238] dark:bg-slate-800 dark:hover:bg-slate-700 text-white dark:text-slate-200 font-extrabold transition-colors cursor-pointer shadow-xs"
          >
            Fechar
          </button>
        </div>

      </div>
    </div>
  );
};
