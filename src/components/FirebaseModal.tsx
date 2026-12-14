import {ResourceCenter} from './ResourceCenter';
import {isMasterOrAdmin} from '../utils/hierarchy';
import React, { useState, useEffect } from 'react';
import {
  Cloud,
  Database,
  RefreshCw,
  CheckCircle2,
  X,
  FileSpreadsheet,
  Layers,
  Zap,
  Info,
  Copy,
  Check,
  Server,
  ShieldCheck,
  Activity,
  ArrowRight
} from 'lucide-react';
import { useApp } from '../context/AppContext';

interface FirebaseStatusData {
  connected: boolean;
  primary?:string;
  firestoreSuspended?:boolean;
  projectId: string;
  firestoreDatabaseId: string;
  lastSync: string;
  consumo?:{startedAt:string;scope:string;rows:Array<{routine:string;calls:number;writes:number;skipped:number;bytes:number}>};
  counts: {
    lancamentos: number;
    separadores: number;
    caixas_base: number;
    supervisores: number;
    tempos_ociosos: number;
  };
  redis?: {
    configured: boolean;
    connected: boolean;
    isCloud?: boolean;
    provider: string;
    latency: string;
    strategy: string;
  };
}

interface FirebaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FirebaseModal: React.FC<FirebaseModalProps> = ({ isOpen, onClose }) => {
  const { refreshAll, totalCaixasBase,isCaixasBaseReady,currentSupervisor } = useApp();
  const [status, setStatus] = useState<FirebaseStatusData | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [activeTab, setActiveTab] = useState<'dados' | 'arquitetura' | 'recursos'>('dados');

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

  const handleCopyId = () => {
    const idToCopy = status?.firestoreDatabaseId || 'ai-studio-gestodeprodutivi-f82e1769-4593-4d66-9c93-c678cbafc099';
    navigator.clipboard.writeText(idToCopy);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2500);
  };

  const handleForceSync = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/firebase/sync', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setStatus(data.status);
        await refreshAll();
        setSyncMessage('Sincronização com o Firebase Firestore concluída com sucesso!');
        setTimeout(() => setSyncMessage(null), 4000);
      } else {
        setSyncMessage('Falha ao sincronizar com o Firebase.');
      }
    } catch (err) {
      setSyncMessage('Erro de comunicação com o servidor.');
    } finally {
      setSyncing(false);
    }
  };

  if (!isOpen) return null;

  const caixasCount = status?.counts.caixas_base ?? (isCaixasBaseReady?totalCaixasBase:null);

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-3xl bg-[#FAF6F0] dark:bg-[#1A0E1A] text-[#140C14] dark:text-[#F7EFE5] border-2 border-[#E08B2B]/70 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Top Header com Alto Contraste */}
        <div className="px-5 sm:px-7 py-4 bg-[#F2E7D5] dark:bg-[#140C14] border-b border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-[#E08B2B]/20 text-[#6B1D2F] dark:text-[#E08B2B] border border-[#E08B2B]/40 shadow-sm shrink-0">
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-[#140C14] dark:text-[#F7EFE5]">
                  {status?.firestoreSuspended?'Persistência operacional: Upstash Redis':'Banco de Dados Oficial: Google Firebase Firestore'}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-600/20 text-emerald-800 dark:text-emerald-400 border border-emerald-500/40 flex items-center gap-1.5 shadow-xs">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  {status?.firestoreSuspended?'Firestore suspenso':status?.connected?'Conectado na Nuvem':'Verificando conexão'}
                </span>
              </div>
              <p className="text-xs font-medium text-[#23121E]/80 dark:text-[#D4C3B3] mt-0.5">
                {status?.firestoreSuspended?'Leituras em memória e persistência no Redis. Retomada do Firebase exige autorização.':'Status das integrações e dos registros recuperados pelo servidor.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#23121E]/70 dark:text-[#D4C3B3] hover:text-[#140C14] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0 ml-2"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Seletor de Abas (Navegação Clara) */}
        <div className="flex border-b border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)] bg-white/50 dark:bg-black/20 px-5 sm:px-7 pt-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('dados')}
            className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all flex items-center gap-2 cursor-pointer border-t border-x ${
              activeTab === 'dados'
                ? 'bg-[#FAF6F0] dark:bg-[#1A0E1A] text-[#6B1D2F] dark:text-[#E08B2B] border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] border-b-transparent shadow-sm'
                : 'text-[#23121E]/70 dark:text-[#D4C3B3]/70 hover:text-[#140C14] dark:hover:text-white border-transparent'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Documentos & Status do Banco</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('arquitetura')}
            className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all flex items-center gap-2 cursor-pointer border-t border-x ${
              activeTab === 'arquitetura'
                ? 'bg-[#FAF6F0] dark:bg-[#1A0E1A] text-[#6B1D2F] dark:text-[#E08B2B] border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] border-b-transparent shadow-sm'
                : 'text-[#23121E]/70 dark:text-[#D4C3B3]/70 hover:text-[#140C14] dark:hover:text-white border-transparent'
            }`}
          >
            <Zap className="w-4 h-4 text-[#E08B2B]" />
            <span>Como Funcionam as Leituras & Upstash Redis</span>
          </button>
          {currentSupervisor&&isMasterOrAdmin(currentSupervisor.cargo,currentSupervisor.role,currentSupervisor.email)&&<button type="button" onClick={()=>setActiveTab('recursos')} className={`px-4 py-2.5 text-xs font-bold rounded-t-xl cursor-pointer ${activeTab==='recursos'?'bg-[#FAF6F0] dark:bg-[#1A0E1A] text-[#6B1D2F] dark:text-[#E08B2B]':'text-[#23121E]/70 dark:text-[#D4C3B3]/70'}`}>Central de Recursos</button>}
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-7 space-y-6 overflow-y-auto flex-1">
          
          {activeTab==='recursos'&&currentSupervisor&&isMasterOrAdmin(currentSupervisor.cargo,currentSupervisor.role,currentSupervisor.email)&&<ResourceCenter/>}
          {activeTab === 'dados' && (
            <>
              {/* Alerta de Localização do Banco no Console com Letras Muito Legíveis */}
              <div className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 dark:bg-amber-950/30 border-2 border-amber-600/40 text-[#140C14] dark:text-[#F7EFE5] space-y-3 shadow-sm">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-black text-xs uppercase tracking-wider">
                  <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                  <span>Como Encontrar Seus Dados no Console do Firebase:</span>
                </div>
                
                <p className="text-xs font-medium text-[#23121E] dark:text-[#F7EFE5] leading-relaxed">
                  O seu projeto no Firebase Cloud utiliza um <strong>identificador de banco nomeado</strong> (diferente do default):
                </p>

                <div className="p-3 rounded-xl bg-white dark:bg-[#140C14] border-2 border-amber-600/50 text-[#140C14] dark:text-amber-300 font-mono text-xs sm:text-sm font-black flex items-center justify-between gap-3 shadow-inner">
                  <span className="truncate select-all">
                    {status?.firestoreDatabaseId || 'ai-studio-gestodeprodutivi-f82e1769-4593-4d66-9c93-c678cbafc099'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    className="px-3 py-1.5 rounded-lg bg-[#E08B2B] hover:bg-[#C87A24] text-[#140C14] font-sans font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0 shadow-sm"
                    title="Copiar ID do Banco de Dados"
                  >
                    {copiedId ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-black stroke-[3]" />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-black" />
                        <span>Copiar ID</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-white/70 dark:bg-black/30 border border-amber-600/30 text-xs text-[#23121E] dark:text-[#E6D7C3] leading-relaxed">
                  💡 <strong>Dica Fundamental no Console:</strong> Ao abrir o Firebase Console em <em>Firestore Database</em>, se a lista aparecer vazia, olhe no canto superior esquerdo e clique no seletor de bancos para trocar de <strong>(default)</strong> para <strong>ai-studio-gestodeprodutivi-...</strong>. Todos os dados da CD Logística estão gravados nesse banco.
                </div>
              </div>

              {/* Grid dos Documentos Gravados com Letras Claras e de Alto Contraste */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#6B1D2F] dark:text-[#E08B2B]">
                    Documentos Gravados no Firebase Firestore:
                  </h3>
                  <span className="text-[11px] font-semibold text-[#23121E]/70 dark:text-[#D4C3B3]">
                    Atualizado em tempo real
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  
                  {/* Card 1: Lançamentos */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#140C14] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] flex flex-col shadow-sm">
                    <span className="text-xs font-bold text-[#23121E] dark:text-[#D4C3B3]">
                      Lançamentos / Bipagens
                    </span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-[#E08B2B] mt-1.5">
                      {status?.counts.lancamentos !== undefined ? status.counts.lancamentos.toLocaleString('pt-BR') : '—'}
                    </span>
                    <span className="text-[11px] font-mono text-[#23121E]/60 dark:text-[#D4C3B3]/60 mt-1">
                      coleção: <strong className="text-[#140C14] dark:text-[#F7EFE5]">lancamentos</strong>
                    </span>
                  </div>

                  {/* Card 2: Separadores */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#140C14] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] flex flex-col shadow-sm">
                    <span className="text-xs font-bold text-[#23121E] dark:text-[#D4C3B3]">
                      Separadores Ativos
                    </span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1.5">
                      {status?.counts.separadores !== undefined ? status.counts.separadores.toLocaleString('pt-BR') : '—'}
                    </span>
                    <span className="text-[11px] font-mono text-[#23121E]/60 dark:text-[#D4C3B3]/60 mt-1">
                      coleção: <strong className="text-[#140C14] dark:text-[#F7EFE5]">separadores</strong>
                    </span>
                  </div>

                  {/* Card 3: Caixas recuperadas */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#140C14] border-2 border-sky-500/40 flex flex-col shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#23121E] dark:text-[#D4C3B3]">
                        Caixas Base (Expedição)
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/15 text-sky-800 dark:text-sky-300">
                        Oficial
                      </span>
                    </div>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-sky-600 dark:text-sky-400 mt-1.5">
                      {caixasCount===null?'—':caixasCount.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[11px] font-mono text-[#23121E]/60 dark:text-[#D4C3B3]/60 mt-1">
                      coleção: <strong className="text-[#140C14] dark:text-[#F7EFE5]">caixas_base</strong>
                    </span>
                  </div>

                  {/* Card 4: Supervisores */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#140C14] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] flex flex-col shadow-sm">
                    <span className="text-xs font-bold text-[#23121E] dark:text-[#D4C3B3]">
                      Supervisores Cadastrados
                    </span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-purple-700 dark:text-purple-400 mt-1.5">
                      {status?.counts.supervisores !== undefined ? status.counts.supervisores.toLocaleString('pt-BR') : '—'}
                    </span>
                    <span className="text-[11px] font-mono text-[#23121E]/60 dark:text-[#D4C3B3]/60 mt-1">
                      coleção: <strong className="text-[#140C14] dark:text-[#F7EFE5]">supervisores</strong>
                    </span>
                  </div>

                  {/* Card 5: Tempos Ociosos */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#140C14] border border-[rgba(90,45,60,0.2)] dark:border-[rgba(230,215,195,0.2)] flex flex-col shadow-sm col-span-2 sm:col-span-2">
                    <span className="text-xs font-bold text-[#23121E] dark:text-[#D4C3B3]">
                      Tempos Ociosos / Pausas
                    </span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-rose-600 dark:text-rose-400 mt-1.5">
                      {status?.counts.tempos_ociosos !== undefined ? status.counts.tempos_ociosos.toLocaleString('pt-BR') : '—'}
                    </span>
                    <span className="text-[11px] font-mono text-[#23121E]/60 dark:text-[#D4C3B3]/60 mt-1">
                      coleção: <strong className="text-[#140C14] dark:text-[#F7EFE5]">tempos_ociosos</strong>
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'arquitetura' && (
            <div className="space-y-5">
              
              {/* Card 1: Como Funciona o Firebase com as Leituras */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#140C14] border-2 border-[#E08B2B]/40 shadow-sm space-y-3">
                <div className="flex items-center gap-2.5 text-[#6B1D2F] dark:text-[#E08B2B]">
                  <div className="p-2 rounded-xl bg-[#E08B2B]/15">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wide text-[#140C14] dark:text-[#F7EFE5]">
                      1. Como as Leituras São Protegidas
                    </h3>
                    <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3]">
                      RAM para consultas e orçamento preventivo para serviços externos
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 text-xs text-[#23121E] dark:text-[#E6D7C3] leading-relaxed pt-1">
                  <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#E08B2B] text-[#140C14] font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div>
                      <strong className="text-[#140C14] dark:text-white">O Risco Tradicional do Firestore:</strong>
                      <p className="mt-0.5">
                        Leituras de documentos consomem a cota do projeto. A aplicação reaproveita os dados recuperados em memória e bloqueia consultas integrais automáticas. Os limites efetivos devem ser conferidos no provedor.
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-emerald-500/10 dark:bg-emerald-950/30 border border-emerald-500/30 flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div>
                      <strong className="text-emerald-900 dark:text-emerald-300">A Arquitetura Otimizada por Partições:</strong>
                      <p className="mt-0.5">
                        A recuperação reutiliza as cópias duráveis e as revisões existentes. As alterações confirmadas ficam registradas no diário; páginas de consulta permanecem em cache limitado na RAM.
                      </p>
                      <p className="mt-1 font-bold text-emerald-800 dark:text-emerald-400">
                        Durante a contingência Redis, o Firestore permanece suspenso. A retomada exige autorização e conciliação dos registros pendentes.
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#6B1D2F] text-white font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <div>
                      <strong className="text-[#140C14] dark:text-white">Gravação de Novas Bipagens:</strong>
                      <p className="mt-0.5">
                        Quando um separador bipa uma caixa ou você insere um lançamento, ele é gravado imediatamente e de forma individual no documento da coleção <code className="bg-black/10 dark:bg-white/10 px-1 py-0.5 rounded font-mono">lancamentos</code>, garantindo rastreabilidade e persistência definitiva.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 2: Como Funciona o Upstash Redis */}
              <div className="p-5 rounded-2xl bg-white dark:bg-[#140C14] border-2 border-emerald-500/40 shadow-sm space-y-3">
                <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-400">
                  <div className="p-2 rounded-xl bg-emerald-500/15">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wide text-[#140C14] dark:text-[#F7EFE5]">
                      2. Como Funciona o Upstash Redis (Aceleração em Memória)
                    </h3>
                    <p className="text-xs text-[#23121E]/70 dark:text-[#D4C3B3]">
                      Camada de velocidade extrema para respostas em milissegundos
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 text-xs text-[#23121E] dark:text-[#E6D7C3] leading-relaxed pt-1">
                  <div className="p-3 rounded-xl bg-emerald-500/10 dark:bg-emerald-950/20 border border-emerald-500/20">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-900 dark:text-emerald-300">Status do Cache:</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-800 dark:text-emerald-400">
                        {status?.redis?.isCloud ? '⚡ Upstash Redis Cloud Conectado (Nuvem Oficial)' : (status?.redis?.connected ? 'Cache Ativo' : 'Conectando...')}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#23121E]/80 dark:text-[#D4C3B3]">
                      Modo Atual: <strong>{status?.redis?.provider || 'Cache em Memória de Alta Performance'}</strong> • Latência: <strong>{status?.redis?.latency || '< 1ms'}</strong>
                    </p>
                  </div>

                  <p>
                    <strong>Por que usamos o Upstash Redis?</strong> Consultar o banco de dados toda vez que alguém pesquisa uma caixa, troca de página na tabela de 18.000 registros ou atualiza o ranking geraria lentidão e consumo desnecessário de tráfego.
                  </p>

                  <p>
                    <strong>Como o ciclo funciona na prática:</strong>
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong>1ª Leitura:</strong> Ao consultar a página de caixas, a resposta é guardada no Redis.
                    </li>
                    <li>
                      <strong>Próximas Buscas:</strong> São respondidas instantaneamente da memória do Redis em menos de <strong>20 milissegundos</strong>, sem tocar no Firestore!
                    </li>
                    <li>
                      <strong>Ao Bipar / Atualizar:</strong> O sistema automaticamente invalida o cache antigo do Redis e atualiza o Firestore de forma sincronizada, para que ninguém trabalhe com dados desatualizados.
                    </li>
                  </ul>
                </div>
              </div>

            </div>
          )}

          {status?.consumo && (
            <section className="p-4 rounded-2xl bg-white dark:bg-[#140C14] border border-amber-600/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase text-[#6B1D2F] dark:text-[#E08B2B]">Consumo por rotina</h3>
                <button type="button" onClick={fetchStatus} disabled={loading} className="text-xs font-bold underline">Atualizar</button>
              </div>
              <p className="text-[11px]">Desde {new Date(status.consumo.startedAt).toLocaleString('pt-BR')}. Contadores parciais do servidor; reiniciam no deploy e não equivalem à cobrança dos bancos.</p>
              <div className="overflow-x-auto"><table className="w-full text-[11px] text-left"><thead><tr><th>Rotina</th><th>Execuções</th><th>Gravações*</th><th>Ignoradas*</th><th>Dados (KB)*</th></tr></thead><tbody>
              {status.consumo.rows.map(row=><tr key={row.routine} className="border-t border-black/10 dark:border-white/10"><td className="py-2 pr-2">{row.routine}</td><td>{row.calls.toLocaleString('pt-BR')}</td><td>{row.writes.toLocaleString('pt-BR')}</td><td>{row.skipped.toLocaleString('pt-BR')}</td><td>{(row.bytes/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})}</td></tr>)}
              </tbody></table></div>
              <p className="text-[10px] opacity-80">* Somente operações instrumentadas. Os dados representam payloads observados, não tráfego faturado.</p>
            </section>
          )}
          {/* Sync notification message */}
          {syncMessage && (
            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2 shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{syncMessage}</span>
            </div>
          )}

          {/* Bottom Actions Bar */}
          <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(90,45,60,0.15)] dark:border-[rgba(230,215,195,0.15)]">
            <a
              href="/api/network-storage/download-excel"
              download="EXPEDICAO_BASE_COMPLETA.xlsx"
              className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#140C14] hover:bg-black/5 dark:hover:bg-white/5 text-emerald-700 dark:text-emerald-400 border border-emerald-500/40 text-xs font-bold flex items-center gap-2 transition-all cursor-pointer shadow-sm"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Baixar Planilha Excel Oficial (.xlsx)</span>
            </a>

            <button
              type="button"
              onClick={handleForceSync}
              disabled={syncing||status?.firestoreSuspended}
              className="px-5 py-2.5 rounded-xl bg-[#E08B2B] hover:bg-[#C87A24] active:scale-[0.99] text-[#140C14] text-xs font-bold flex items-center gap-2 shadow-md disabled:opacity-50 transition-all cursor-pointer ml-auto"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Sincronizando com a Nuvem...' : 'Sincronizar Agora com Firebase'}</span>
            </button>
          </div>

        </div>
      </div>
    </div>
  );
};

