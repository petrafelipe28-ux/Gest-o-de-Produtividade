import fs from 'fs';
import path from 'path';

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

const DATA_DIR = path.resolve(process.env.CD_DATA_DIR || path.join(process.cwd(), 'data'));
const CONFIG_FILE = path.join(DATA_DIR, 'sharepoint_config.json');
const QUEUE_FILE = path.join(DATA_DIR, 'sharepoint_queue.json');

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

  constructor() {
    this.ensureDir();
    this.loadConfig();
    this.loadQueue();
    // Inicia worker de reenvio a cada 30 segundos para garantir que nada se perca
    setInterval(() => this.processQueue(), 30000);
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
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(this.config, null, 2), 'utf-8');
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

  public syncHistory(lancamentos: Array<{
    data: string;
    separador_nome: string;
    caixa: string;
    pedido: string;
    itens: number;
    observacoes?: string;
    autor: string;
  }>): { queued: number; message: string } {
    if (!this.config.webhookUrl) {
      return { queued: 0, message: 'URL do Webhook não configurada.' };
    }

    // Force enable if syncing history
    this.config.enabled = true;
    this.saveConfig();

    let count = 0;
    const nowLocal = new Date();
    lancamentos.forEach(l => {
      this.queue.push({
        tipo_evento: 'LANCAMENTO_EXPEDICAO',
        data: l.data.split('T')[0],
        hora: nowLocal.toLocaleTimeString('pt-BR'),
        colaborador: l.separador_nome,
        caixa: l.caixa,
        pedido: l.pedido,
        itens: l.itens,
        observacao: l.observacoes,
        supervisor: l.autor || 'Supervisor',
        timestamp: l.data
      });
      count++;
    });

    this.saveQueue();
    setImmediate(() => this.processQueue());

    return {
      queued: count,
      message: `${count} lançamento(s) enfileirados para sincronização com o SharePoint.`
    };
  }

  public getConfig(): SharePointConfig & { queueSize: number } {
    return {
      ...this.config,
      queueSize: this.queue.length
    };
  }

  public updateConfig(updates: Partial<SharePointConfig>): SharePointConfig & { queueSize: number } {
    this.config = {
      ...this.config,
      ...updates
    };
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
    if (!this.config.enabled || !this.config.webhookUrl) {
      return;
    }

    if (payload.tipo_evento === 'LANCAMENTO_EXPEDICAO' && !this.config.syncLancamentos) {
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
    const targetUrl = (url || this.config.webhookUrl || '').trim();
    if (!targetUrl) {
      return { success: false, message: 'URL do Webhook não informada.' };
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
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout seguro

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'CD-Logistica-SharePoint-Sync/3.0'
        },
        body: JSON.stringify(testPayload),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (response.ok || response.status === 200 || response.status === 202) {
        this.config.lastStatus = 'success';
        this.config.lastMessage = 'Conexão validada com sucesso! O SharePoint / Power Automate recebeu a mensagem.';
        this.config.lastSync = new Date().toISOString();
        this.saveConfig();
        return {
          success: true,
          message: 'Webhook testado com sucesso! Resposta HTTP ' + response.status
        };
      } else {
        const text = await response.text().catch(() => '');
        throw new Error(`Servidor retornou status HTTP ${response.status}: ${text.slice(0, 100)}`);
      }
    } catch (err: any) {
      const errMsg = err.name === 'AbortError' ? 'Tempo limite esgotado (Timeout de 10s).' : err.message;
      this.config.lastStatus = 'error';
      this.config.lastMessage = `Falha no teste: ${errMsg}`;
      this.saveConfig();
      return { success: false, message: errMsg };
    }
  }

  public async processQueue() {
    if (this.isProcessing || this.queue.length === 0 || !this.config.enabled || !this.config.webhookUrl) {
      return;
    }

    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const item = this.queue[0];
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s timeout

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
            signal: controller.signal
          });
          clearTimeout(timeoutId);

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
          console.warn('[SharePoint] Falha de conexão ao enviar para webhook:', itemErr.message);
          this.config.lastStatus = 'error';
          this.config.lastMessage = `Conexão instável: ${itemErr.message}. Dados salvos na fila segura.`;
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
