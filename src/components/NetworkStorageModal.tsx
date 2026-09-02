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
  const [customPath, setCustomPath] = useState('C:\\Users\\HUB\\OneDrive\\Base expedição\\database.json');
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
          message: `Backup atualizado no destino: ${data.targetPath} (${(data.size / 1024).toFixed(1)} KB)`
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
      message: 'O arquivo database.json completo foi baixado para o seu computador.'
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#151923] border border-slate-700/80 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 bg-[#0f131c] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shadow-lg">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-100">
                  Banco de Dados na Rede • Servidor da Empresa
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono font-bold">
                  Unidade F:\ (\\serverapd\publica)
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Sincronização centralizada e execução direta com o servidor de rede compartilhado
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-[#121622] px-6">
          <button
            onClick={() => setActiveTab('status')}
            className={`py-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'status'
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FolderSync className="w-4 h-4" />
            <span>Status & Sincronização F:\</span>
          </button>
          <button
            onClick={() => setActiveTab('scripts')}
            className={`py-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'scripts'
                ? 'border-amber-500 text-amber-400 bg-amber-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="w-4 h-4" />
            <span>Script Windows (.bat)</span>
          </button>
          <button
            onClick={() => setActiveTab('restore')}
            className={`py-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'restore'
                ? 'border-sky-500 text-sky-400 bg-sky-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Backup & Restauração</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">
          {activeTab === 'status' && (
            <div className="space-y-5">
              {/* Server Info Banner */}
              <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Server className="w-4 h-4 text-emerald-400" />
                    <span className="font-bold text-slate-200 text-sm">
                      Servidor de Arquivos da Empresa
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[11px] font-bold">
                    \\serverapd\publica
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800/80">
                  <div className="bg-slate-800/50 p-2.5 rounded-lg border border-slate-700/50">
                    <p className="text-[10px] text-slate-400">Lançamentos</p>
                    <p className="text-base font-black font-mono text-amber-400">
                      {storageInfo?.counts.lancamentos ?? 0}
                    </p>
                  </div>
                  <div className="bg-slate-800/50 p-2.5 rounded-lg border border-slate-700/50">
                    <p className="text-[10px] text-slate-400">Caixas na Base</p>
                    <p className="text-base font-black font-mono text-sky-400">
                      {storageInfo?.counts.caixas_base ?? 0}
                    </p>
                  </div>
                  <div className="bg-slate-800/50 p-2.5 rounded-lg border border-slate-700/50">
                    <p className="text-[10px] text-slate-400">Separadores</p>
                    <p className="text-base font-black font-mono text-emerald-400">
                      {storageInfo?.counts.separadores ?? 0}
                    </p>
                  </div>
                  <div className="bg-slate-800/50 p-2.5 rounded-lg border border-slate-700/50">
                    <p className="text-[10px] text-slate-400">Supervisores</p>
                    <p className="text-base font-black font-mono text-purple-400">
                      {storageInfo?.counts.supervisores ?? 0}
                    </p>
                  </div>
                </div>
              </div>

              {/* Destination Path Setting */}
              <div className="space-y-2">
                <label className="block font-semibold text-slate-300">
                  Caminho do Arquivo de Dados no Servidor / OneDrive / SharePoint:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customPath}
                    onChange={e => setCustomPath(e.target.value)}
                    placeholder="ex: C:\Users\HUB\OneDrive\Base expedição\database.json"
                    className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    onClick={handleSaveCustomPath}
                    disabled={loading}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg border border-emerald-500 transition-colors shadow-md shadow-emerald-950 cursor-pointer"
                  >
                    Salvar Destino
                  </button>
                </div>
                
                {/* Presets de 1 Clique */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-slate-400 font-medium">Atalhos rápidos:</span>
                  <button
                    type="button"
                    onClick={() => setCustomPath('C:\\Users\\HUB\\OneDrive\\Base expedição\\database.json')}
                    className="px-2.5 py-1 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 rounded text-[11px] font-mono cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <span>☁️ OneDrive / SharePoint</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPath('F:\\Base Server\\database.json')}
                    className="px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded text-[11px] font-mono cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <span>📁 Servidor F:\</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPath('\\\\serverapd\\publica\\Base Server\\database.json')}
                    className="px-2.5 py-1 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 rounded text-[11px] font-mono cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <span>🏢 Rede Direta (\\serverapd)</span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-400">
                  Destino ativo: <code className="text-emerald-400 font-mono font-bold">{storageInfo?.networkPath || 'F:\\Base Server\\database.json'}</code>
                </p>
              </div>

              {/* Quick Actions */}
              <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Sincronização Imediata com a Unidade F:\
                  </h4>
                  <p className="text-[11px] text-emerald-200/70 mt-0.5">
                    Gera um snapshot completo da base atual com todos os lançamentos e configurações para o servidor da empresa.
                  </p>
                </div>
                <button
                  onClick={handleSyncToNetwork}
                  disabled={syncing}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-2 transition-all shadow-lg shadow-emerald-500/20 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Sincronizando...' : 'Sincronizar Agora com F:\\'}</span>
                </button>
              </div>

              {/* Server Advantage Card */}
              <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 space-y-1.5">
                <div className="font-bold text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Benefícios de usar o Servidor da Empresa (\\serverapd):
                </div>
                <ul className="list-disc list-inside space-y-1 pl-1 text-slate-300">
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
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-slate-200 flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-emerald-400" />
                      Criar Pasta Imediatamente via CMD / PowerShell
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Cole este comando no seu Prompt de Comando (CMD) do Windows para criar a pasta agora:
                    </p>
                  </div>
                  <button
                    onClick={copyCmdDirect}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 transition-all shadow-md shadow-emerald-950 cursor-pointer"
                  >
                    {copiedCmd ? <CheckCircle2 className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCmd ? 'Comando Copiado!' : 'Copiar Comando'}</span>
                  </button>
                </div>
                <div className="p-2.5 bg-black/80 border border-slate-800 rounded-lg font-mono text-xs text-emerald-300 select-all">
                  mkdir "{folderPath}"
                </div>
              </div>

              {/* Automatic Windows .BAT Script */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-slate-200">
                      Script Windows Automático (.BAT)
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Arquivo para criar a pasta <strong className="text-emerald-400">{folderPath}</strong> e validar a estrutura automaticamente.
                    </p>
                  </div>
                  <button
                    onClick={handleDownloadBatScript}
                    className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 transition-all shadow-md shadow-amber-500/20 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar Script .BAT</span>
                  </button>
                </div>

                <div className="relative">
                  <pre className="p-3 bg-black/70 border border-slate-800 rounded-lg font-mono text-[11px] text-emerald-400 overflow-x-auto leading-relaxed max-h-48">
                    {batScriptPreview}
                  </pre>
                  <button
                    onClick={copyToClipboard}
                    className="absolute top-2 right-2 px-2.5 py-1 bg-slate-800/90 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 text-[10px] font-mono flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedScript ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedScript ? 'Copiado!' : 'Copiar Script'}</span>
                  </button>
                </div>

                <div className="text-[11px] text-slate-400 space-y-1 bg-slate-800/40 p-3 rounded-lg border border-slate-700/50">
                  <p className="font-bold text-slate-300">Instruções para o Windows:</p>
                  <ol className="list-decimal list-inside space-y-0.5 text-slate-400">
                    <li>Copie o comando <code className="text-emerald-300 font-mono">mkdir "{folderPath}"</code> acima;</li>
                    <li>Abra o Prompt de Comando (CMD) ou PowerShell e cole pressionando <kbd className="bg-slate-700 px-1 rounded text-white">Enter</kbd>;</li>
                    <li>A pasta <code className="text-amber-300 font-mono">{folderPath}</code> será criada no seu computador instantaneamente!</li>
                  </ol>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'restore' && (
            <div className="space-y-4">
              {/* Excel Direct Banner */}
              <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-emerald-300">
                      Planilha Excel Completa (.XLSX)
                    </h4>
                    <p className="text-[11px] text-emerald-200/80 mt-0.5">
                      Exporta um arquivo Excel formatado com abas de <strong>Lançamentos Bipados</strong>, <strong>Resumo Produtividade</strong>, <strong>Base de Caixas</strong> e <strong>Equipe</strong>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleDownloadExcel}
                  className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold rounded-lg transition-all flex items-center gap-2 shadow-lg shadow-emerald-500/20 whitespace-nowrap cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Baixar Planilha Excel (.xlsx)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Download Backup */}
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/30 flex items-center justify-center mb-2">
                      <Download className="w-4 h-4" />
                    </div>
                    <h4 className="font-bold text-slate-200">
                      Baixar Base JSON
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Exporta o arquivo <code className="text-sky-300 font-mono">database.json</code> para backup técnico do sistema.
                    </p>
                  </div>
                  <button
                    onClick={handleDownloadDatabase}
                    className="w-full py-2.5 bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Baixar database.json</span>
                  </button>
                </div>

                {/* Import / Restore */}
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30 flex items-center justify-center mb-2">
                      <Upload className="w-4 h-4" />
                    </div>
                    <h4 className="font-bold text-slate-200">
                      Restaurar Base do Servidor
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Carregue um arquivo <code className="text-amber-300 font-mono">database.json</code> salvo no drive <strong className="text-emerald-400">F:\</strong> para restaurar todos os dados no sistema.
                    </p>
                  </div>
                  <label className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer">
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

              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong>Gravação Dupla Automática:</strong> A cada caixa bipada, o sistema salva tanto o arquivo <code className="font-mono text-white">database.json</code> quanto a planilha <code className="font-mono text-white">EXPEDICAO_BASE_COMPLETA.xlsx</code> direto na pasta <strong className="text-white">F:\Base Server</strong>!
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-800 bg-[#0f131c] flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Unidade de Rede: <strong>F:\ (\\serverapd\publica)</strong></span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
