import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  Cloud,
  Share2,
  CheckCircle2,
  AlertCircle,
  Play,
  RotateCw,
  Copy,
  ExternalLink,
  ShieldCheck,
  Zap,
  Info,
  X,
  FileSpreadsheet,
  Layers,
  Lock
} from 'lucide-react';

interface SharePointConfigData {
  webhookUrl: string;
  webhookConfigured?: boolean;
  enabled: boolean;
  syncLancamentos: boolean;
  syncTemposOciosos: boolean;
  lastSync?: string;
  lastStatus?: 'success' | 'error' | 'idle';
  lastMessage?: string;
  totalSyncedCount: number;
  queueSize: number;
  pedidosLiberados?: boolean;
  pedidosPendentes?: number;
  pedidosConfirmados?: number;
  pedidosEmRetentativa?: number;
  pedidosRetidos?: number;
  proximaRetentativa?: string;
  auditoriaHistorico?: {provisorios:number;invalidos:number;ambiguos:number;atualizadoEm:string};
}

interface SharePointSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SharePointSyncModal: React.FC<SharePointSyncModalProps> = ({
  isOpen,
  onClose
}) => {
  const { currentSupervisor } = useApp();
  const [config, setConfig] = useState<SharePointConfigData>({
    webhookUrl: '',
    enabled: false,
    syncLancamentos: true,
    syncTemposOciosos: true,
    lastStatus: 'idle',
    lastMessage: 'Aguardando configuração de Webhook.',
    totalSyncedCount: 0,
    queueSize: 0
  });

  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [syncingHistory, setSyncingHistory] = useState(false);
  const [historyResult, setHistoryResult] = useState<string | null>(null);

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/sharepoint/config');
      if (res.ok) {
        const data = await res.json();
        setConfig(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchConfig();
      setTestResult(null);
      setHistoryResult(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const canTest = !!config.webhookUrl.trim() || !!config.webhookConfigured;
  const handleSave = async () => {
    try {
      setSaving(true);
      const willEnable = config.webhookUrl.trim().length > 0 ? true : config.enabled;
      const res = await fetch('/api/sharepoint/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: config.webhookUrl.trim(),
          enabled: willEnable,
          syncLancamentos: config.syncLancamentos,
          syncTemposOciosos: config.syncTemposOciosos
        })
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Erro ao salvar configurações');
      if (res.ok) {
        const updated = await res.json();
        setConfig(updated);
        setTestResult({
          success: true,
          message: 'Configurações de sincronização salvas e ativadas com sucesso!'
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || 'Erro ao salvar configurações'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncHistory = async () => {
    if (!config.webhookConfigured) {
      setHistoryResult('Por favor, informe a URL do Webhook antes de sincronizar.');
      return;
    }
    try {
      setSyncingHistory(true);
      setHistoryResult(null);
      const res = await fetch('/api/sharepoint/sync-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      setHistoryResult(data.message || 'Sincronização iniciada com sucesso!');
      fetchConfig();
    } catch (err: any) {
      setHistoryResult(err.message || 'Falha ao sincronizar histórico');
    } finally {
      setSyncingHistory(false);
    }
  };

  const handleTest = async () => {
    if (!canTest) {
      setTestResult({
        success: false,
        message: 'Por favor, informe a URL do Webhook do Power Automate antes de testar.'
      });
      return;
    }

    try {
      setTesting(true);
      setTestResult(null);
      const res = await fetch('/api/sharepoint/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: config.webhookUrl.trim()
        })
      });
      const data = await res.json();
      setTestResult(data);
      fetchConfig();
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || 'Erro de comunicação ao testar webhook'
      });
    } finally {
      setTesting(false);
    }
  };

  const jsonSchemaExample = `{
  "type": "object",
  "properties": {
    "tipo_evento": { "type": "string" },
    "operacao": { "type": "string" },
    "chave_evento": { "type": "string" },
    "data": { "type": "string" },
    "hora": { "type": "string" },
    "colaborador": { "type": "string" },
    "caixa": { "type": "string" },
    "pedido": { "type": "string" },
    "itens": { "type": "number" },
    "tipo_pausa": { "type": "string" },
    "hora_inicio": { "type": "string" },
    "hora_fim": { "type": "string" },
    "duracao_minutos": { "type": "number" },
    "ociosidade_excedente_minutos": { "type": "number" },
    "observacao": { "type": "string" },
    "supervisor": { "type": "string" },
    "timestamp": { "type": "string" }
  }
}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#231523] border border-[rgba(230,215,195,0.2)] rounded-[12px] w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-[#F7EFE5]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[rgba(230,215,195,0.1)] bg-[#1A0E1A] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30 flex items-center justify-center shadow-lg">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#F7EFE5] flex items-center gap-2">
                <span>Sincronização com SharePoint / OneDrive</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-[4px] bg-[#2D8A66]/20 text-[#2D8A66] border border-[#2D8A66]/30 font-mono">
                  100% Blindado
                </span>
              </h2>
              <p className="text-xs text-[#D4C3B3] mt-0.5">
                Envio automático em segundo plano sem travar a operação nem a tela
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#D4C3B3] hover:text-[#F7EFE5] rounded-[6px] hover:bg-[#2E1C2E] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-[#D4C3B3]">
          {/* Status Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Box 1: Status */}
            <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-3.5 flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-[#B8A898] font-bold block">
                  Status do Envio
                </span>
                <div className="flex items-center gap-1.5 mt-1 font-bold">
                  {config.pedidosLiberados === false && config.enabled && config.syncLancamentos ? (
                    <span className="text-amber-400 flex items-center gap-1"><Lock className="w-4 h-4" /> Envio de pedidos bloqueado</span>
                  ) : config.enabled && config.webhookConfigured ? (
                    config.lastStatus === 'success' ? (
                      <span className="text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" /> Ativo e Conectado
                      </span>
                    ) : config.lastStatus === 'error' ? (
                      <span className="text-amber-400 flex items-center gap-1">
                        <AlertCircle className="w-4 h-4" /> Instabilidade (Fila Ativa)
                      </span>
                    ) : (
                      <span className="text-[#E08B2B] flex items-center gap-1">
                        <Zap className="w-4 h-4" /> Pronto para Sincronizar
                      </span>
                    )
                  ) : (
                    <span className="text-[#B8A898]">Pausado / Desativado</span>
                  )}
                </div>
              </div>
              <div className="w-8 h-8 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)] flex items-center justify-center text-[#D4C3B3]">
                <Cloud className="w-4 h-4" />
              </div>
            </div>

            {/* Box 2: Total Sincronizados */}
            <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-3.5 flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-[#B8A898] font-bold block">
                  Total Enviado com Sucesso
                </span>
                <div className="text-xl font-extrabold font-mono text-emerald-400 mt-0.5">
                  {config.totalSyncedCount || 0}
                </div>
              </div>
              <div className="w-8 h-8 rounded-[6px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>

            {/* Box 3: Fila de Contingência */}
            <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-3.5 flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-[#B8A898] font-bold block">
                  Fila de Retentativa
                </span>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span className="text-xl font-extrabold font-mono text-[#E08B2B]">
                    {config.queueSize || 0}
                  </span>
                  <span className="text-[10px] text-[#B8A898]">pendentes</span>
                </div>
              </div>
              <div className="w-8 h-8 rounded-[6px] bg-[#E08B2B]/15 text-[#E08B2B] border border-[#E08B2B]/30 flex items-center justify-center">
                <Layers className="w-4 h-4" />
              </div>
            </div>
          </div>

          {config.lastMessage && <div role="status" className="text-xs text-[#D4C3B3] border border-[rgba(230,215,195,0.15)] rounded-[6px] p-2">{config.lastMessage}{config.pedidosPendentes !== undefined && <> · Pedidos na fila: {config.pedidosPendentes} · Gravações confirmadas na fila durável: {config.pedidosConfirmados ?? 0} · Pedidos em retentativa individual: {config.pedidosEmRetentativa ?? 0} · Eventos retidos por divergência com o histórico: {config.pedidosRetidos ?? 0}</>}{config.proximaRetentativa && <> · Nova tentativa geral após {new Date(config.proximaRetentativa).toLocaleTimeString('pt-BR')}</>}</div>}

          {config.auditoriaHistorico && <p className="text-[11px] text-[#D4C3B3]">Histórico: {config.auditoriaHistorico.provisorios} registros provisórios, {config.auditoriaHistorico.invalidos} inválidos e {config.auditoriaHistorico.ambiguos} pedidos com identificação divergente, não enfileirados na última conferência. Esses números não devem ser somados automaticamente à fila.</p>}

          {/* Blindagem Explanation */}
          <div className="bg-[#2D8A66]/15 border border-[#2D8A66]/30 rounded-[8px] p-3 flex items-start gap-2.5 text-[#F7EFE5]">
            <ShieldCheck className="w-4 h-4 text-[#2D8A66] shrink-0 mt-0.5" />
            <div className="text-[11px] leading-relaxed">
              <strong>Garantia de Não-Travamento:</strong> Todo envio para o Power Automate roda em <em>background (segundo plano não-bloqueante)</em>. O envio de pedidos aguarda confirmação de gravação; falhas preservam os registros na fila para reenvio.
            </div>
          </div>

          {/* Form Configuration */}
          <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#F7EFE5] text-xs uppercase tracking-wider">
                Configuração do Webhook
              </h3>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                  className="rounded border-[rgba(230,215,195,0.3)] bg-[#231523] text-[#E08B2B] focus:ring-[#E08B2B] accent-[#E08B2B] w-4 h-4"
                />
                <span className="text-xs font-semibold text-[#F7EFE5]">
                  {config.enabled ? 'Sincronização Ativa' : 'Sincronização Desativada'}
                </span>
              </label>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#D4C3B3] uppercase tracking-wider mb-1">
                URL HTTP POST do Power Automate
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="https://prod-xx.brazilsouth.logic.azure.com:443/workflows/..."
                  value={config.webhookUrl}
                  onChange={(e) => setConfig({ ...config, webhookUrl: e.target.value })}
                  className="flex-1 bg-[#231523] border border-[rgba(230,215,195,0.2)] focus:border-[#E08B2B] rounded-[6px] px-3 py-2 text-xs font-mono text-[#F7EFE5] placeholder:text-[#B8A898]"
                />
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || !canTest}
                  className="px-3 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] active:bg-[#C87A2A] disabled:opacity-40 disabled:cursor-not-allowed text-[#140C14] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{testing ? 'Testando...' : 'Testar Conexão'}</span>
                </button>
              </div>
              <p className="text-[10px] text-[#B8A898] mt-1">
                Copie esta URL gerada na etapa <em>"Quando uma solicitação HTTP é recebida"</em> do Power Automate.
              </p>
            </div>

            {/* Event Filter Options */}
            <div className="pt-2 border-t border-[rgba(230,215,195,0.1)]">
              <label className="block text-[11px] font-semibold text-[#D4C3B3] uppercase tracking-wider mb-2">
                Quais dados enviar automaticamente:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.syncLancamentos}
                    onChange={(e) => setConfig({ ...config, syncLancamentos: e.target.checked })}
                    className="rounded border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#2D8A66] focus:ring-0 accent-[#2D8A66] w-3.5 h-3.5"
                  />
                  <div>
                    <span className="font-semibold text-[#F7EFE5] block text-xs">Lançamentos de Expedição</span>
                    <span className="text-[10px] text-[#D4C3B3]">Caixas bipadas, pedidos, itens e horários</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[#231523] border border-[rgba(230,215,195,0.15)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.syncTemposOciosos}
                    onChange={(e) => setConfig({ ...config, syncTemposOciosos: e.target.checked })}
                    className="rounded border-[rgba(230,215,195,0.3)] bg-[#1A0E1A] text-[#E08B2B] focus:ring-0 accent-[#E08B2B] w-3.5 h-3.5"
                  />
                  <div>
                    <span className="font-semibold text-[#F7EFE5] block text-xs">Pausas e Tempo Ocioso</span>
                    <span className="text-[10px] text-[#D4C3B3]">Almoço, café, banheiro, duração e excedentes</span>
                  </div>
                </label>
              </div>
            </div>

            {/* Sync History & Diagnostics */}
            <div className="pt-2 border-t border-[rgba(230,215,195,0.1)] flex items-center justify-between gap-3">
              <div>
                <span className="font-semibold text-[#F7EFE5] block text-xs">Sincronizar Histórico Já Lançado</span>
                <span className="text-[10px] text-[#D4C3B3]">Prepara os pedidos completos do histórico na fila permanente; o envio depende da liberação e confirmação do fluxo.</span>
              </div>
              <button
                type="button"
                onClick={handleSyncHistory}
                disabled={syncingHistory || !config.webhookConfigured}
                className="px-3 py-1.5 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] disabled:opacity-40 disabled:cursor-not-allowed font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <RotateCw className={`w-3.5 h-3.5 ${syncingHistory ? 'animate-spin' : ''}`} />
                <span>{syncingHistory ? 'Enviando...' : 'Sincronizar Bipes Anteriores'}</span>
              </button>
            </div>

            {historyResult && (
              <div className="p-2.5 rounded-[6px] bg-[#E08B2B]/15 border border-[#E08B2B]/30 text-[#F7EFE5] text-xs flex items-center gap-2">
                <Info className="w-4 h-4 text-[#E08B2B] shrink-0" />
                <span>{historyResult}</span>
              </div>
            )}

            {testResult && (
              <div
                className={`p-3 rounded-[6px] border flex items-start gap-2 text-xs animate-in fade-in ${
                  testResult.success
                    ? 'bg-[#2D8A66]/20 border-[#2D8A66]/40 text-[#F7EFE5]'
                    : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                }`}
              >
                {testResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-[#2D8A66] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-bold block">
                    {testResult.success ? 'Comunicação confirmada (não comprova gravação)' : 'Falha na Validação'}
                  </span>
                  <span>{testResult.message}</span>
                </div>
              </div>
            )}
          </div>

          {/* Quick Guide / JSON Schema for Power Automate */}
          <div className="bg-[#1A0E1A] border border-[rgba(230,215,195,0.15)] rounded-[8px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-[#2D8A66]" />
                <h3 className="font-bold text-[#F7EFE5] text-xs">
                  Esquema JSON do Power Automate (Copiar e Colar)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(jsonSchemaExample);
                  setCopiedJson(true);
                  setTimeout(() => setCopiedJson(false), 2000);
                }}
                className="px-2 py-1 rounded-[4px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] hover:text-[#F7EFE5] border border-[rgba(230,215,195,0.15)] text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedJson ? 'Copiado!' : 'Copiar JSON'}</span>
              </button>
            </div>

            <p className="text-[11px] text-[#D4C3B3]">
              No gatilho HTTP do Power Automate, cole este JSON no campo <strong>Esquema JSON do corpo da solicitação</strong>. Para pedidos, use Pedido como chave única: UPSERT cria apenas se não existir e atualiza se existir. Responda HTTP 200 após a gravação, com ok=true, pedido, operacao e chave_evento iguais aos recebidos. HTTP 202 não confirma gravação. Rejeição exclusiva de um pedido: HTTP 400, 409 ou 422 com ok=false, escopo=pedido e as mesmas chaves recebidas. Falhas gerais pausam a fila. Trate TESTE separadamente, sem criar pedidos.
            </p>

            <pre className="bg-[#231523] border border-[rgba(230,215,195,0.15)] rounded-[6px] p-3 text-[10px] font-mono text-[#F7EFE5] overflow-x-auto max-h-36">
              {jsonSchemaExample}
            </pre>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-[rgba(230,215,195,0.1)] bg-[#1A0E1A] flex items-center justify-between">
          <span className="text-[10px] text-[#B8A898] font-mono">
            {config.lastSync ? `Última sincronização: ${new Date(config.lastSync).toLocaleTimeString('pt-BR')}` : 'Nenhuma sincronização realizada'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-[6px] bg-[#2E1C2E] hover:bg-[#3B243B] text-[#D4C3B3] border border-[rgba(230,215,195,0.15)] font-semibold text-xs transition-colors cursor-pointer"
            >
              Fechar
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-[6px] bg-[#E08B2B] hover:bg-[#F29B38] text-[#140C14] font-bold text-xs shadow-md shadow-[#E08B2B]/20 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Salvando...' : 'Salvar Configurações'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
