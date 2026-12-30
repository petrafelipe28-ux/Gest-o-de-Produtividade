import {RetryBackoff} from './retryBackoff';
import {resourceBudget} from './resourceBudgetManager';
import fs from 'fs';
import path from 'path';
import {sharePointOutbox} from './sharepointOutbox';
import type {Lancamento} from '../src/types';

export interface SharePointConfig {
  webhookUrl: string;
  enabled: boolean;
  syncLancamentos: boolean;
  syncTemposOciosos: boolean;
  lastSync?: string;
  lastStatus?: 'success' | 'error' | 'idle';
  lastMessage?: string;
  totalSyncedCount: number;
}

export interface SharePointPayload {
  tipo_evento: 'LANCAMENTO_EXPEDICAO' | 'TEMPO_OCIOSO' | 'PAUSA_INICIADA' | 'PAUSA_FINALIZADA' | 'TESTE';
  data: string;
  hora: string;
  colaborador: string;
  caixa?: string;
  pedido?: string;
  itens?: number;
  tipo_pausa?: string;
  hora_inicio?: string;
  hora_fim?: string;
  duracao_minutos?: number;
  ociosidade_excedente_minutos?: number;
  observacao?: string;
  supervisor: string;
  timestamp: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'sharepoint_config.json');
const QUEUE_FILE = path.join(DATA_DIR, 'sharepoint_queue.json');

type PublicSharePointConfig = Pick<SharePointConfig, 'enabled' | 'syncLancamentos' | 'syncTemposOciosos' | 'lastSync' | 'lastStatus' | 'totalSyncedCount'> & { webhookUrl: ''; webhookConfigured: boolean; queueSize: number; lastMessage: string; pedidosLiberados: boolean; pedidosPendentes: number; pedidosConfirmados: number; pedidosEmRetentativa: number; proximaRetentativa?: string; pedidosRetidos?: number; auditoriaHistorico?: {provisorios:number;invalidos:number;ambiguos:number;atualizadoEm:string} };

function allowedWebhook(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname;
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (host.endsWith('.logic.azure.com') || host.endsWith('.api.powerplatform.com') ||
        (!!process.env.SHAREPOINT_WEBHOOK_HOST && host === process.env.SHAREPOINT_WEBHOOK_HOST));
  } catch { return false; }
}

class SharePointService {
  private config: SharePointConfig = {
    webhookUrl: '',
    enabled: false,
    syncLancamentos: true,
    syncTemposOciosos: true,
    lastStatus: 'idle',
    lastMessage: 'Aguardando configuração de Webhook do Power Automate / SharePoint.',
    totalSyncedCount: 0
  };

  private queue: SharePointPayload[] = [];
  private isProcessing = false;
  private getHistory?:()=>Lancamento[];

  constructor() {
    this.ensureDir();
    this.loadConfig();
    if (process.env.SHAREPOINT_WEBHOOK_URL) {
      this.config.webhookUrl = process.env.SHAREPOINT_WEBHOOK_URL;
      if (!fs.existsSync(CONFIG_FILE)) {
        this.config.enabled = true;
        this.config.syncTemposOciosos = false;
      }
    }
    this.loadQueue();
  }

  public startQueue(getHistory:()=>Lancamento[]) {
    this.getHistory=getHistory;
    let reconciling=false;
    const reconcileBackoff=new RetryBackoff(1200000,3600000);
    const reconcile=async()=>{
      if(reconciling||!reconcileBackoff.ready())return;
      reconciling=true;
      try{
        await resourceBudget.run('sharepoint-history-reconcile','optional',async()=>{
          await sharePointOutbox.stage(getHistory(),'UPSERT',false,true);
          await sharePointOutbox.refresh();
        });
        this.queue=this.queue.filter(item=>item.tipo_evento!=='LANCAMENTO_EXPEDICAO');
        this.saveQueue();
        reconcileBackoff.success();
      }catch{const retryMs=reconcileBackoff.failure();console.warn('[SharePoint] Reconciliação da fila pendente; será repetida.',{retryMs});}
      finally{reconciling=false;}
    };
    void reconcile();
    // The durable outbox stages every confirmed write immediately. Full-history
    // reconciliation is a safety net, not the primary delivery mechanism.
    setInterval(()=>void reconcile(),600000).unref();
    setInterval(()=>void this.processQueue(),30000).unref();
  }

  private ensureDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private loadConfig() {
    try {
      if (fs.existsSync(CONFIG_FILE)) {
        const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
        this.config = { ...this.config, ...JSON.parse(raw) };
      }
    } catch (e) {
      console.error('[SharePoint] Erro ao carregar config:', e);
    }
  }

  private saveConfig() {
    try {
      this.ensureDir();
      const config = { ...this.config };
      if (process.env.SHAREPOINT_WEBHOOK_URL) config.webhookUrl = '';
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), { encoding: 'utf-8', mode: 0o600 });
    } catch (e) {
      console.error('[SharePoint] Erro ao salvar config:', e);
    }
  }

  private loadQueue() {
    try {
      if (fs.existsSync(QUEUE_FILE)) {
        const raw = fs.readFileSync(QUEUE_FILE, 'utf-8');
        this.queue = JSON.parse(raw);
      }
    } catch (e) {
      this.queue = [];
    }
  }

  private saveQueue() {
    try {
      this.ensureDir();
      fs.writeFileSync(QUEUE_FILE, JSON.stringify(this.queue, null, 2), 'utf-8');
    } catch (e) {
      console.error('[SharePoint] Erro ao salvar fila:', e);
    }
  }

  public async syncHistory(lancamentos:Lancamento[]):Promise<{queued:number;message:string}>{
    const queued=await sharePointOutbox.stage(lancamentos,'UPSERT',true,true);
    return {queued,message:queued+' pedido(s) preparados na fila permanente. Envio depende do fluxo UPSERT confirmado.'};
  }

  public getConfig(): PublicSharePointConfig {
    const { enabled, syncLancamentos, syncTemposOciosos, lastSync, lastStatus, totalSyncedCount } = this.config;
    const pedidosLiberados=process.env.SHAREPOINT_UPSERT_READY==='true';
    return { enabled, syncLancamentos, syncTemposOciosos, pedidosLiberados, pedidosPendentes:sharePointOutbox.pending, pedidosConfirmados:sharePointOutbox.acknowledged, pedidosEmRetentativa:sharePointOutbox.deferred, proximaRetentativa:sharePointOutbox.retryAt, auditoriaHistorico:sharePointOutbox.historyAudit, pedidosRetidos:sharePointOutbox.retainedCount, lastSync:sharePointOutbox.lastSync||lastSync, lastStatus:sharePointOutbox.lastStatus==='idle'?lastStatus:sharePointOutbox.lastStatus, totalSyncedCount:sharePointOutbox.acknowledged+totalSyncedCount,
      webhookUrl: '', webhookConfigured: !!this.config.webhookUrl, queueSize: sharePointOutbox.pending + this.queue.filter(item=>item.tipo_evento!=='LANCAMENTO_EXPEDICAO').length,
      lastMessage: !pedidosLiberados ? 'Fila permanente preparada; envio de pedidos bloqueado até validação do fluxo Power Automate.' : !enabled || !syncLancamentos ? 'Envio de pedidos pausado na configuração.' : !allowedWebhook(this.config.webhookUrl) ? 'Webhook de pedidos não configurado ou inválido.' : sharePointOutbox.lastMessage };
  }

  public updateConfig(updates: Partial<SharePointConfig>): PublicSharePointConfig {
    if (!updates || typeof updates !== 'object' ||
        (updates.webhookUrl !== undefined && typeof updates.webhookUrl !== 'string')) throw new Error('Webhook inválido');
    const url = updates.webhookUrl?.trim();
    if (url && (!allowedWebhook(url) || process.env.SHAREPOINT_WEBHOOK_URL)) throw new Error('Webhook inválido');
    if (url) this.config.webhookUrl = url;
    for (const key of ['enabled', 'syncLancamentos', 'syncTemposOciosos'] as const) {
      if (typeof updates[key] === 'boolean') this.config[key] = updates[key]!;
    }
    this.saveConfig();
    if (this.config.enabled && this.config.webhookUrl) {
      // Tenta processar pendências
      this.processQueue();
    }
    return this.getConfig();
  }

  /**
   * Envia evento em segundo plano (Blindado contra travamento).
   * Se der timeout ou erro de rede, cai na fila persistente para retry automático.
   */
  public enqueue(payload: SharePointPayload) {
    if(payload.tipo_evento==='LANCAMENTO_EXPEDICAO')return;
    if (!this.config.enabled || !this.config.webhookUrl) {
      return;
    }

    if ((payload.tipo_evento.includes('PAUSA') || payload.tipo_evento === 'TEMPO_OCIOSO') && !this.config.syncTemposOciosos) {
      return;
    }

    // Adiciona na fila e dispara em background
    this.queue.push(payload);
    this.saveQueue();

    // Dispara sem esperar retorno (Non-blocking / Fire-and-forget)
    setImmediate(() => this.processQueue());
  }

  /**
   * Dispara teste imediato para validar webhook
   */
  public async testConnection(url?: string): Promise<{ success: boolean; message: string }> {
    if(process.env.SHAREPOINT_MIGRATION_ISOLATED==='true')return {success:false,message:'Sincronização SharePoint isolada para conciliação.'};
    const targetUrl = (typeof url === 'string' && url.trim()) || this.config.webhookUrl;
    if (!allowedWebhook(targetUrl)) {
      return { success: false, message: 'Informe um endereço HTTPS válido do Power Automate.' };
    }

    const testPayload: SharePointPayload = {
      tipo_evento: 'TESTE',
      data: new Date().toISOString().split('T')[0],
      hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      colaborador: 'Teste de Conexão SharePoint',
      observacao: 'Disparo de teste do sistema CD Logística para Power Automate / SharePoint.',
      supervisor: 'Administrador / Sistema',
      timestamp: new Date().toISOString()
    };

    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'CD-Logistica-SharePoint-Sync/3.0'
        },
        body: JSON.stringify(testPayload),
        signal: AbortSignal.timeout(10000),
        redirect: 'error'
      });

      if (response.ok || response.status === 200 || response.status === 202) {
        this.config.lastStatus = 'success';
        this.config.lastMessage = 'Conexão validada com sucesso! O SharePoint / Power Automate recebeu a mensagem.';
        this.config.lastSync = new Date().toISOString();
        this.saveConfig();
        return {
          success: true,
          message: 'Webhook respondeu HTTP ' + response.status + '. Este teste confirma comunicação, não a gravação de pedidos nem a validação UPSERT.'
        };
      } else {
        this.config.lastStatus = 'error';
        this.saveConfig();
        return { success: false, message: 'Power Automate respondeu HTTP ' + response.status };
      }
    } catch (err: any) {
      const errMsg = err.name === 'TimeoutError' ? 'Tempo limite esgotado (10s).' : 'Não foi possível comunicar com o Power Automate.';
      this.config.lastStatus = 'error';
      this.config.lastMessage = `Falha no teste: ${errMsg}`;
      this.saveConfig();
      return { success: false, message: errMsg };
    }
  }

  public async processQueue() {
    if(process.env.SHAREPOINT_MIGRATION_ISOLATED==='true')return;
    if(this.getHistory&&this.config.enabled&&this.config.syncLancamentos&&allowedWebhook(this.config.webhookUrl))void resourceBudget.run('sharepoint-dispatch','optional',()=>sharePointOutbox.dispatch(this.config.webhookUrl,this.getHistory!));
    if (this.isProcessing || this.queue.length === 0 || !this.config.enabled || !allowedWebhook(this.config.webhookUrl)) {
      return;
    }

    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const item = this.queue[0];
        if(item.tipo_evento==='LANCAMENTO_EXPEDICAO')break;
        try {
          // Enrich payload with all casing and naming variations to guarantee match in Power Automate
          const enrichedBody = {
            ...item,
            // Materiais / Itens aliases
            itens: item.itens ?? 0,
            Itens: item.itens ?? 0,
            ITENS: item.itens ?? 0,
            materiais: item.itens ?? 0,
            Materiais: item.itens ?? 0,
            MATERIAIS: item.itens ?? 0,
            quantidade: item.itens ?? 0,
            Quantidade: item.itens ?? 0,
            pecas: item.itens ?? 0,
            Pecas: item.itens ?? 0,
            // Colaborador / Separador aliases
            colaborador: item.colaborador,
            Colaborador: item.colaborador,
            separador: item.colaborador,
            Separador: item.colaborador,
            nome: item.colaborador,
            Nome: item.colaborador,
            // Pedido aliases
            pedido: item.pedido || '',
            Pedido: item.pedido || '',
            numero_pedido: item.pedido || '',
            NumeroPedido: item.pedido || '',
            // Caixa aliases
            caixa: item.caixa || '',
            Caixa: item.caixa || '',
            // Data / Hora aliases
            data: item.data,
            Data: item.data,
            hora: item.hora,
            Hora: item.hora,
            supervisor: item.supervisor,
            Supervisor: item.supervisor
          };

          const response = await fetch(this.config.webhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'CD-Logistica-SharePoint-Sync/3.0'
            },
            body: JSON.stringify(enrichedBody),
            signal: AbortSignal.timeout(8000),
            redirect: 'error'
          });

          if (response.ok || response.status === 200 || response.status === 202) {
            // Sucesso -> remove da fila
            this.queue.shift();
            this.config.totalSyncedCount = (this.config.totalSyncedCount || 0) + 1;
            this.config.lastSync = new Date().toISOString();
            this.config.lastStatus = 'success';
            this.config.lastMessage = `Último envio com sucesso: ${item.tipo_evento} (${item.colaborador})`;
          } else {
            // Se a Microsoft retornou erro de rate-limit ou servidor, interrompe e tenta no próximo ciclo
            console.warn(`[SharePoint] Falha HTTP ${response.status} ao sincronizar item.`);
            this.config.lastStatus = 'error';
            this.config.lastMessage = `Servidor SharePoint respondeu status HTTP ${response.status}. Item mantido na fila de reenvio.`;
            break;
          }
        } catch (itemErr: any) {
          // Erro de rede ou timeout
          console.warn('[SharePoint] Falha de conexão ao enviar para webhook.');
          this.config.lastStatus = 'error';
          this.config.lastMessage = 'Conexão instável. Item mantido na fila de reenvio.';
          break;
        }
      }
    } finally {
      this.saveQueue();
      this.saveConfig();
      this.isProcessing = false;
    }
  }
}

export const sharePointService = new SharePointService();
