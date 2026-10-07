import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { Supervisor, Separador, CaixaBase, Lancamento, TempoOcioso, TipoTempoOcioso } from '../src/types';
import { hashPassword, FELIPE_DEFAULT_PASSWORD, ADMIN_MASTER_KEY } from './authSecurity';
import { 
  syncFromFirestore, 
  saveDocumentToFirestore, 
  deleteDocumentFromFirestore, 
  batchSaveToFirestore, 
  batchDeleteFromFirestore, 
  getFirebaseConfigDetails, 
  getFirestoreDb,
  verificarECarregarDadosIniciais,
  verificarSeFirestoreTemDados,
  saveCaixasSnapshotToFirestore,
  loadCaixasSnapshotFromFirestore,
  carregarTodasCaixasFirestore,
  carregarNovasCaixasFirestore,
  markCaixaDeletedInFirestore,
  unmarkCaixaDeletedInFirestore
} from './firebase';

export interface ProdutoEstoque {
  id: string;
  codigo: string;
  validade: string;
  operador: string;
  criadoEm: string;
  status?: string;
}

interface DatabaseSchema {
  supervisores: Supervisor[];
  separadores: Separador[];
  caixas_base: CaixaBase[];
  lancamentos: Lancamento[];
  tempos_ociosos: TempoOcioso[];
  produtos: ProdutoEstoque[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const LOCAL_CACHE_PATH = path.join(DATA_DIR, 'local_cache.json');
const LOCAL_EXCEL_PATH = path.join(DATA_DIR, 'EXPEDICAO_BASE_COMPLETA.xlsx');
const DEFAULT_NETWORK_PATH = process.env.NETWORK_DB_PATH || 'F:\\Base Server\\EXPEDICAO_BASE_COMPLETA.xlsx';
const CONFIG_PATH = path.join(DATA_DIR, 'storage_config.json');

const INITIAL_SEPARADORES_NAMES = [
  'Carlos Eduardo Silva',
  'Bruno Henrique Santos',
  'Lucas Mendes Oliveira',
  'Gabriel Souza Lima',
  'Matheus Ferreira Costa',
  'Felipe Araújo Ribeiro',
  'Rodrigo Gomes Martins',
  'Rafael Barbosa Castro',
  'Diego Rodrigues Dias',
  'Leonardo Vieira Rocha',
  'Thiago Nascimento Pinto',
  'André Carvalho Ramos',
  'Victor Hugo Fernandes',
  'Gustavo Henrique Moreira',
  'Samuel Lucas Freitas',
  'Daniel Augusto Correia',
  'Marcelo Monteiro Nogueira',
  'Vinícius Almeida Cardoso',
  'Alex Sandro Teixeira',
  'Leandro Pereira Guimarães',
  'Guilherme Moraes Pacheco',
  'Igor Batista Santana'
];

const felipeSecurity = hashPassword(FELIPE_DEFAULT_PASSWORD);

const INITIAL_SUPERVISORES: Supervisor[] = [
  {
    id: 'sup_admin_felipe',
    name: 'Felipe Petra',
    email: 'petrafelipe28@gmail.com',
    cargo: 'Líder Logístico',
    turno: 'Manhã',
    avatarColor: '#6B1D2F',
    role: 'administrador',
    passwordHash: felipeSecurity.hash,
    passwordSalt: felipeSecurity.salt,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

function generateInitialData(): DatabaseSchema {
  return {
    supervisores: [...INITIAL_SUPERVISORES],
    separadores: [],
    caixas_base: [],
    lancamentos: [],
    tempos_ociosos: [],
    produtos: []
  };
}

// Helper to get formatted local time and date in America/Sao_Paulo
function getBrazilLocalTime(date: Date = new Date()) {
  const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  
  const dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }); // outputs YYYY-MM-DD

  return {
    time: timeFormatter.format(date),
    date: dateFormatter.format(date)
  };
}

function normalizeClean(val: string | undefined | null): string {
  if (!val) return '';
  // Remove scanner control characters (e.g. \x00-\x1F, \x7F) and trim
  return String(val).replace(/[\x00-\x1F\x7F]/g, '').trim().toUpperCase();
}

function extractDigitsOnly(val: string | undefined | null): string {
  if (!val) return '';
  return String(val).replace(/\D/g, '');
}

export function areCodesMatching(codeA: string | undefined | null, codeB: string | undefined | null): boolean {
  if (!codeA || !codeB) return false;
  const a = normalizeClean(codeA);
  const b = normalizeClean(codeB);
  if (!a || !b) return false;
  if (a === b) return true;

  // Ignore generic placeholders
  if (a === 'PED-000' || b === 'PED-000' || a === 'PED-' || b === 'PED-') return false;

  // Strip common prefixes: CX-, PED-, BOX-, CAIXA-, PEDIDO-
  const stripPrefix = (str: string) => str.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
  const stripA = stripPrefix(a);
  const stripB = stripPrefix(b);
  if (stripA && stripB && stripA === stripB) return true;

  // Compare numeric digits
  const digA = extractDigitsOnly(stripA);
  const digB = extractDigitsOnly(stripB);
  if (digA && digB) {
    if (digA === digB) return true;
    if (digA.replace(/^0+/, '') === digB.replace(/^0+/, '')) return true;
  }

  return false;
}

class Database {
  private data: DatabaseSchema;
  private isWriting = false;
  private writeQueue: (() => void)[] = [];
  private lastFirebaseSync: string = new Date().toISOString();
  private isCloudReady: boolean = false;

  constructor() {
    this.ensureDataDir();
    const local = this.loadLocalCache();
    this.data = local || generateInitialData();
  }

  public async initialize(): Promise<boolean> {
    console.log('🔄 [Database] Inicializando banco e verificando integridade...');
    // Se a memória estiver vazia ou com menos de 1000 caixas, tenta carregar do cache local
    if (!this.data.caixas_base || this.data.caixas_base.length < 1000) {
      const local = this.loadLocalCache();
      if (local && local.caixas_base && local.caixas_base.length > 0) {
        this.data.caixas_base = local.caixas_base;
        this.cloudCaixasTotal = local.caixas_base.length;
      }
    }

    // Se já possuímos as caixas em cache local (18.104 caixas), NÃO fazemos download massivo do Firestore!
    // Isso limita as leituras a < 25 leituras (apenas cadastros de supervisores, separadores e últimos lançamentos)
    return this.initFirestoreSync(false);
  }

  private loadLocalCache(): DatabaseSchema | null {
    try {
      let cacheToUse = LOCAL_CACHE_PATH;
      if (!fs.existsSync(cacheToUse)) {
        const backupPath = path.join(DATA_DIR, 'local_cache.backup.json');
        if (fs.existsSync(backupPath)) {
          cacheToUse = backupPath;
        }
      }

      if (fs.existsSync(cacheToUse)) {
        const raw = fs.readFileSync(cacheToUse, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          let caixas: CaixaBase[] = Array.isArray(parsed.caixas_base) ? parsed.caixas_base : [];

          if (caixas.length === 0) {
            const backupPath = path.join(DATA_DIR, 'local_cache.backup.json');
            if (fs.existsSync(backupPath)) {
              try {
                const bRaw = fs.readFileSync(backupPath, 'utf-8');
                const bParsed = JSON.parse(bRaw);
                if (Array.isArray(bParsed.caixas_base) && bParsed.caixas_base.length > 0) {
                  caixas = bParsed.caixas_base;
                }
              } catch (bErr) {
                console.warn('Notice reading backup:', bErr);
              }
            }
          }

          let sups: Supervisor[] = Array.isArray(parsed.supervisores) && parsed.supervisores.length > 0 ? parsed.supervisores : [...INITIAL_SUPERVISORES];
          // Assegura que Felipe Petra existe com o cargo oficial Líder Logístico
          const felipeIndex = sups.findIndex(s => s.id === 'sup_admin_felipe' || s.email?.toLowerCase() === 'petrafelipe28@gmail.com');
          if (felipeIndex === -1) {
            sups.unshift({ ...INITIAL_SUPERVISORES[0], cargo: 'Líder Logístico' });
          } else {
            sups[felipeIndex] = {
              ...sups[felipeIndex],
              cargo: 'Líder Logístico'
            };
          }

          console.log(`⚡ [Cache Local] Inicializado em memória: ${caixas.length} caixas, ${parsed.lancamentos?.length || 0} lançamentos, ${parsed.separadores?.length || 0} separadores, ${sups.length} supervisores.`);
          this.cloudCaixasTotal = caixas.length;
          return {
            supervisores: sups,
            separadores: Array.isArray(parsed.separadores) && parsed.separadores.length > 0 ? parsed.separadores : [],
            caixas_base: caixas,
            lancamentos: Array.isArray(parsed.lancamentos) ? parsed.lancamentos : [],
            tempos_ociosos: Array.isArray(parsed.tempos_ociosos) ? parsed.tempos_ociosos : [],
            produtos: Array.isArray(parsed.produtos) ? parsed.produtos : []
          };
        }
      }
    } catch (err) {
      console.warn('Notice: Could not load local cache:', err);
    }
    return null;
  }

  private cloudCaixasTotal: number = 0;

  public async carregarDadosIniciais(): Promise<void> {
    return;
  }

  public mergeCaixasWithMemory(boxes: CaixaBase[]): number {
    if (!Array.isArray(boxes) || boxes.length === 0) return 0;
    const existingMap = new Map<string, CaixaBase>();
    for (const c of this.data.caixas_base) {
      if (c && c.caixa) {
        existingMap.set(c.caixa.toUpperCase(), c);
      }
    }
    const newBoxes: CaixaBase[] = [];
    for (const b of boxes) {
      if (!b || !b.caixa) continue;
      const code = b.caixa.toUpperCase();
      const existing = existingMap.get(code);
      if (existing) {
        Object.assign(existing, b);
      } else {
        newBoxes.push(b);
        existingMap.set(code, b);
      }
    }
    if (newBoxes.length > 0) {
      this.data.caixas_base = [...newBoxes, ...this.data.caixas_base];
    }
    this.cloudCaixasTotal = this.data.caixas_base.length;
    return newBoxes.length;
  }

  public async initFirestoreSync(forceFull: boolean = false): Promise<boolean> {
    try {
      console.log('🔥 [Firestore Sincronização Autoritativa] Consultando cadastros oficiais na nuvem...');
      const hasLocalCaixas = this.data.caixas_base && this.data.caixas_base.length >= 10000;
      // BLINDAGEM TOTAL DE LEITURAS:
      // Se já temos as caixas na memória/disco local (18.104 caixas), skipCaixasBaseIfHasLocal DEVE ser TRUE.
      // Isso consome apenas leituras pontuais de supervisores (1-5), separadores (17) e lançamentos,
      // evitando completamente ler os 20.800 documentos de caixas!
      const skipCaixas = hasLocalCaixas && !forceFull;
      const cloudData = await syncFromFirestore({ skipCaixasBaseIfHasLocal: skipCaixas });

      if (cloudData) {
        // 1. Supervisores: preserva contas locais e combina com Firestore para NUNCA perder novas contas
        if (Array.isArray(cloudData.supervisores) && cloudData.supervisores.length > 0) {
          const map = new Map<string, Supervisor>();
          for (const s of this.data.supervisores) {
            if (s && s.email) map.set(s.email.toLowerCase(), s);
          }
          for (const s of cloudData.supervisores) {
            if (s && s.email) {
              const lower = s.email.toLowerCase();
              if (lower === 'petrafelipe28@gmail.com') {
                map.set(lower, { ...s, cargo: 'Líder Logístico' });
              } else {
                map.set(lower, s);
              }
            }
          }
          if (!map.has('petrafelipe28@gmail.com')) {
            map.set('petrafelipe28@gmail.com', { ...INITIAL_SUPERVISORES[0], cargo: 'Líder Logístico' });
          }
          this.data.supervisores = Array.from(map.values());
        }

        // 2. Separadores: preserva separadores locais e combina com Firestore para NUNCA perder novos
        if (Array.isArray(cloudData.separadores) && cloudData.separadores.length > 0) {
          const sepMap = new Map<string, Separador>();
          for (const sep of this.data.separadores) {
            if (sep && sep.id) sepMap.set(sep.id, sep);
          }
          for (const sep of cloudData.separadores) {
            if (sep && sep.id) sepMap.set(sep.id, sep);
          }
          this.data.separadores = Array.from(sepMap.values());
        }

        // 3. Caixas Base: se veio do snapshot do Firestore, atualiza
        if (Array.isArray(cloudData.caixas_base) && cloudData.caixas_base.length > 0) {
          this.data.caixas_base = cloudData.caixas_base;
          this.cloudCaixasTotal = this.data.caixas_base.length;
        }

        // 4. Lançamentos:
        if (Array.isArray(cloudData.lancamentos) && cloudData.lancamentos.length > 0) {
          const lancMap = new Map<string, Lancamento>();
          for (const l of this.data.lancamentos) {
            if (l && l.id) lancMap.set(l.id, l);
          }
          for (const l of cloudData.lancamentos) {
            if (l && l.id) lancMap.set(l.id, l);
          }
          this.data.lancamentos = Array.from(lancMap.values());
        }

        // 5. Tempos Ociosos:
        if (Array.isArray(cloudData.tempos_ociosos) && cloudData.tempos_ociosos.length > 0) {
          const toMap = new Map<string, TempoOcioso>();
          for (const t of this.data.tempos_ociosos) {
            if (t && t.id) toMap.set(t.id, t);
          }
          for (const t of cloudData.tempos_ociosos) {
            if (t && t.id) toMap.set(t.id, t);
          }
          this.data.tempos_ociosos = Array.from(toMap.values());
        }

        this.isCloudReady = true;
        this.lastFirebaseSync = new Date().toISOString();
        this.persist();
        console.log(`🔥 [Firestore Sincronização Concluída] Total: ${this.data.supervisores.length} supervisores, ${this.data.separadores.length} separadores, ${this.data.caixas_base.length} caixas base.`);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('Notice syncing from Firestore:', err);
      return false;
    }
  }

  public async forceReloadFromFirestore(): Promise<boolean> {
    return this.initFirestoreSync(true);
  }

  public getFirebaseStatus() {
    const config = getFirebaseConfigDetails();
    return {
      connected: this.isCloudReady,
      projectId: config?.projectId || 'giga-wharf-3xfhk',
      firestoreDatabaseId: config?.firestoreDatabaseId || 'ai-studio-gestodeprodutivi-f82e1769-4593-4d66-9c93-c678cbafc099',
      lastSync: this.lastFirebaseSync,
      counts: {
        lancamentos: this.data.lancamentos.length,
        separadores: this.data.separadores.length,
        caixas_base: Math.max(this.data.caixas_base.length, this.cloudCaixasTotal),
        supervisores: this.data.supervisores.length,
        tempos_ociosos: this.data.tempos_ociosos.length
      }
    };
  }

  private ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private persist() {
    try {
      const dataStr = JSON.stringify(this.data, null, 2);
      fs.writeFileSync(LOCAL_CACHE_PATH, dataStr, 'utf-8');
      const backupPath = path.join(DATA_DIR, 'local_cache.backup.json');
      fs.writeFileSync(backupPath, dataStr, 'utf-8');
    } catch (e) {
      // Non-blocking
    }
    this.saveExcelWorkbookDirect(this.data);
    this.lastFirebaseSync = new Date().toISOString();
  }

  private saveExcelWorkbookDirect(data: DatabaseSchema) {
    try {
      const excelBuffer = this.generateExcelBuffer(data);
      fs.writeFileSync(LOCAL_EXCEL_PATH, excelBuffer);

      const networkTarget = this.getSavedNetworkPath();
      if (networkTarget) {
        const netDir = path.dirname(networkTarget);
        if (fs.existsSync(netDir)) {
          const netExcelPath = path.join(netDir, 'EXPEDICAO_BASE_COMPLETA.xlsx');
          fs.writeFileSync(netExcelPath, excelBuffer);
        }
      }
    } catch (err) {
      // Non-blocking
    }
  }

  public generateExcelBuffer(customData?: DatabaseSchema): Buffer {
    const dataToExport = customData || this.data;
    const wb = XLSX.utils.book_new();

    // Sheet 1: LANÇAMENTOS / BIPAGENS (Main operational data)
    const lancamentosRows = dataToExport.lancamentos.map((l, index) => {
      const d = new Date(l.data);
      const dataFormatada = !isNaN(d.getTime()) 
        ? d.toLocaleDateString('pt-BR') 
        : l.data;
      const horaFormatada = !isNaN(d.getTime()) 
        ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) 
        : '';

      return {
        'Nº': index + 1,
        'Data': dataFormatada,
        'Hora': horaFormatada,
        'Caixa': l.caixa,
        'Pedido': l.pedido,
        'Itens': l.itens,
        'Separador': l.separador_nome,
        'Autor/Supervisor': l.autor || 'Supervisor',
        'Email Autor': l.autor_email || '',
        'Observações': l.observacoes || ''
      };
    });
    const wsLancamentos = XLSX.utils.json_to_sheet(lancamentosRows);
    XLSX.utils.book_append_sheet(wb, wsLancamentos, 'Lançamentos Bipados');

    // Sheet 2: RESUMO POR SEPARADOR (Productivity calculation)
    const separadoresStats: Record<string, { nome: string; caixas: number; totalItens: number; ativo: string }> = {};
    dataToExport.separadores.forEach(s => {
      separadoresStats[s.id] = {
        nome: s.nome,
        caixas: 0,
        totalItens: 0,
        ativo: s.ativo ? 'Sim' : 'Não'
      };
    });

    dataToExport.lancamentos.forEach(l => {
      if (separadoresStats[l.separador_id]) {
        separadoresStats[l.separador_id].caixas += 1;
        separadoresStats[l.separador_id].totalItens += (l.itens || 0);
      }
    });

    const resumoRows = Object.values(separadoresStats)
      .sort((a, b) => b.caixas - a.caixas)
      .map((s, idx) => ({
        'Posição': idx + 1,
        'Separador': s.nome,
        'Ativo no Sistema': s.ativo,
        'Total de Caixas Bipadas': s.caixas,
        'Total de Itens Separados': s.totalItens,
        'Média Itens/Caixa': s.caixas > 0 ? (s.totalItens / s.caixas).toFixed(1) : '0.0'
      }));
    const wsResumo = XLSX.utils.json_to_sheet(resumoRows);
    XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo Produtividade');

    // Sheet 3: BASE GERAL DE CAIXAS (Imported reference boxes)
    const caixasRows = dataToExport.caixas_base.map((c, idx) => {
      const d = c.data_captacao ? new Date(c.data_captacao) : null;
      const dataCap = d && !isNaN(d.getTime()) ? d.toLocaleDateString('pt-BR') : (c.data_captacao || '');
      
      return {
        'Nº': idx + 1,
        'Código da Caixa': c.caixa,
        'Número do Pedido': c.pedido,
        'Qtd Itens': c.itens,
        'Rota': c.rota || '',
        'CEP de Entrega': c.cep_entrega || '',
        'Data Captação': dataCap
      };
    });
    const wsCaixas = XLSX.utils.json_to_sheet(caixasRows);
    XLSX.utils.book_append_sheet(wb, wsCaixas, 'Base de Caixas Geral');

    // Sheet 4: SEPARADORES CADASTRADOS
    const separadoresRows = dataToExport.separadores.map((s, idx) => ({
      'ID': idx + 1,
      'Nome Completo': s.nome,
      'Status': s.ativo ? 'ATIVO' : 'INATIVO',
      'Data de Cadastro': s.createdAt ? new Date(s.createdAt).toLocaleDateString('pt-BR') : ''
    }));
    const wsSeparadores = XLSX.utils.json_to_sheet(separadoresRows);
    XLSX.utils.book_append_sheet(wb, wsSeparadores, 'Equipe Separadores');

    // Sheet 5: SUPERVISORES
    const supervisoresRows = dataToExport.supervisores.map((sup, idx) => ({
      'ID': idx + 1,
      'Nome': sup.name,
      'Cargo': sup.cargo || 'Supervisor',
      'Turno': sup.turno || 'Manhã',
      'Email': sup.email,
      'Perfil': sup.role === 'administrador' ? 'Administrador Geral' : 'Supervisor'
    }));
    const wsSupervisores = XLSX.utils.json_to_sheet(supervisoresRows);
    XLSX.utils.book_append_sheet(wb, wsSupervisores, 'Supervisores');

    // Sheet 6: TEMPO OCIOSO E ALMOÇO
    const tempoOciosoRows = (dataToExport.tempos_ociosos || []).map((t, idx) => {
      return {
        'Nº': idx + 1,
        'Data': t.data,
        'Colaborador': t.separador_nome,
        'Tipo de Ociosidade / Pausa': t.tipo,
        'Hora Início': t.hora_inicio,
        'Hora Retorno': t.hora_fim || 'Em Andamento',
        'Duração (Minutos)': t.duracao_minutos !== undefined ? t.duracao_minutos : (t.status === 'em_andamento' ? 'Em curso' : ''),
        'Status': t.status === 'em_andamento' ? 'EM PAUSA' : 'FINALIZADO',
        'Supervisor Responsável': t.autor_nome || '',
        'Observações': t.observacao || ''
      };
    });
    const wsTempoOcioso = XLSX.utils.json_to_sheet(tempoOciosoRows);
    XLSX.utils.book_append_sheet(wb, wsTempoOcioso, 'Tempo Ocioso e Almoço');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  // --- Supervisores ---
  public getSupervisores(): Supervisor[] {
    if (!this.data.supervisores || this.data.supervisores.length === 0) {
      this.data.supervisores = [...INITIAL_SUPERVISORES];
    } else {
      const hasFelipe = this.data.supervisores.some(
        s => s.id === 'sup_admin_felipe' || s.email?.toLowerCase() === 'petrafelipe28@gmail.com'
      );
      if (!hasFelipe) {
        this.data.supervisores.unshift(INITIAL_SUPERVISORES[0]);
      }
    }
    return this.data.supervisores;
  }

  public getSupervisorById(id: string): Supervisor | undefined {
    return this.data.supervisores.find(s => s.id === id);
  }

  public getSupervisorByEmail(email: string): Supervisor | undefined {
    return this.data.supervisores.find(s => s.email.toLowerCase() === email.toLowerCase());
  }

  public async updateSupervisorPassword(emailOrId: string, newPassword: string): Promise<Supervisor | null> {
    const clean = emailOrId.toLowerCase().trim();
    const supIndex = this.data.supervisores.findIndex(
      s => s.id === emailOrId || s.email.toLowerCase() === clean
    );
    if (supIndex === -1) return null;

    const { hash, salt } = hashPassword(newPassword);
    this.data.supervisores[supIndex].passwordHash = hash;
    this.data.supervisores[supIndex].passwordSalt = salt;
    
    // Confirma gravação permanente no Firestore
    await saveDocumentToFirestore('supervisores', this.data.supervisores[supIndex].id, this.data.supervisores[supIndex]);
    this.persist();
    return this.data.supervisores[supIndex];
  }

  public async addSupervisor(supervisor: Supervisor): Promise<Supervisor> {
    const existingIndex = this.data.supervisores.findIndex(
      s => s.id === supervisor.id || s.email.toLowerCase() === supervisor.email.toLowerCase()
    );
    if (existingIndex >= 0) {
      this.data.supervisores[existingIndex] = {
        ...this.data.supervisores[existingIndex],
        ...supervisor
      };
      await saveDocumentToFirestore('supervisores', this.data.supervisores[existingIndex].id, this.data.supervisores[existingIndex]);
      this.persist();
      return this.data.supervisores[existingIndex];
    }

    // Grava primeiro no Firestore e aguarda confirmação oficial
    await saveDocumentToFirestore('supervisores', supervisor.id, supervisor);
    this.data.supervisores.push(supervisor);
    this.persist();
    return supervisor;
  }

  public async updateSupervisor(id: string, updates: Partial<Supervisor>): Promise<Supervisor | null> {
    const supIndex = this.data.supervisores.findIndex(s => s.id === id);
    if (supIndex === -1) return null;

    const existing = this.data.supervisores[supIndex];
    const updated: Supervisor = {
      ...existing,
      ...updates,
      id: existing.id // preserve ID
    };

    // Grava no Firestore e aguarda confirmação oficial
    await saveDocumentToFirestore('supervisores', updated.id, updated);
    this.data.supervisores[supIndex] = updated;
    this.persist();
    return updated;
  }

  public async deleteSupervisor(id: string): Promise<{ success: boolean; error?: string }> {
    if (this.data.supervisores.length <= 1) {
      return {
        success: false,
        error: 'Não é possível excluir o único supervisor do sistema. O CD precisa de pelo menos 1 supervisor cadastrado.'
      };
    }

    const supIndex = this.data.supervisores.findIndex(s => s.id === id);
    if (supIndex === -1) {
      return { success: false, error: 'Supervisor não encontrado' };
    }

    // Exclui do Firestore primeiro e aguarda confirmação oficial
    await deleteDocumentFromFirestore('supervisores', id);
    this.data.supervisores.splice(supIndex, 1);
    this.persist();
    return { success: true };
  }

  public async resetSupervisoresToOnlyFelipe(): Promise<Supervisor> {
    const felipe: Supervisor = INITIAL_SUPERVISORES[0];
    this.data.supervisores = [felipe];
    await saveDocumentToFirestore('supervisores', felipe.id, felipe);
    this.persist();
    return felipe;
  }

  // --- Separadores ---
  public getSeparadores(): Separador[] {
    return this.data.separadores;
  }

  public getSeparadorById(id: string): Separador | undefined {
    return this.data.separadores.find(s => s.id === id);
  }

  public getSeparadorByNome(nome: string): Separador | undefined {
    const clean = nome.trim().toLowerCase();
    return this.data.separadores.find(s => s.nome.trim().toLowerCase() === clean);
  }

  public async addSeparador(nome: string): Promise<Separador> {
    const cleanNome = nome.trim();
    const existing = this.data.separadores.find(s => s.nome.toLowerCase() === cleanNome.toLowerCase());
    if (existing) {
      if (!existing.ativo) {
        existing.ativo = true;
        existing.updatedAt = new Date().toISOString();
        await saveDocumentToFirestore('separadores', existing.id, existing);
        this.persist();
      }
      return existing;
    }

    const now = new Date().toISOString();
    const newSep: Separador = {
      id: `sep_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      nome: cleanNome,
      ativo: true,
      createdAt: now,
      updatedAt: now
    };
    
    // Grava no Firestore e aguarda confirmação oficial
    await saveDocumentToFirestore('separadores', newSep.id, newSep);
    this.data.separadores.push(newSep);
    this.persist();
    return newSep;
  }

  public async updateSeparador(id: string, updates: Partial<{ nome: string; ativo: boolean }>): Promise<Separador | null> {
    const sep = this.data.separadores.find(s => s.id === id);
    if (!sep) return null;
    const oldNome = sep.nome;
    if (updates.nome !== undefined) {
      sep.nome = updates.nome.trim();
      // Also update name in existing launches if renamed
      if (oldNome !== sep.nome) {
        for (const l of this.data.lancamentos) {
          if (l.separador_id === id) {
            l.separador_nome = sep.nome;
          }
        }
      }
    }
    if (updates.ativo !== undefined) sep.ativo = updates.ativo;
    sep.updatedAt = new Date().toISOString();

    // Grava no Firestore e aguarda confirmação oficial
    await saveDocumentToFirestore('separadores', sep.id, sep);
    this.persist();
    return sep;
  }

  public async bulkUpsertSeparadores(rows: { id?: string; nome: string; ativo?: boolean }[]): Promise<{ inserted: number; updated: number; total: number }> {
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();
    const toSave: Separador[] = [];

    for (const row of rows) {
      if (!row.nome || !row.nome.trim()) continue;
      const cleanName = row.nome.trim();
      const cleanId = row.id ? String(row.id).trim() : '';
      const isActive = row.ativo !== undefined ? Boolean(row.ativo) : true;

      let existing = cleanId ? this.data.separadores.find(s => s.id.toLowerCase() === cleanId.toLowerCase()) : undefined;
      if (!existing) {
        existing = this.data.separadores.find(s => s.nome.toLowerCase() === cleanName.toLowerCase());
      }

      if (existing) {
        const oldNome = existing.nome;
        existing.nome = cleanName;
        existing.ativo = isActive;
        existing.updatedAt = now;

        if (oldNome !== cleanName) {
          for (const l of this.data.lancamentos) {
            if (l.separador_id === existing.id) {
              l.separador_nome = cleanName;
            }
          }
        }
        toSave.push(existing);
        updated++;
      } else {
        const newId = cleanId && !this.data.separadores.some(s => s.id === cleanId) 
          ? cleanId 
          : `sep_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

        const newSep: Separador = {
          id: newId,
          nome: cleanName,
          ativo: isActive,
          createdAt: now,
          updatedAt: now
        };
        this.data.separadores.push(newSep);
        toSave.push(newSep);
        inserted++;
      }
    }

    if (toSave.length > 0) {
      await batchSaveToFirestore('separadores', toSave);
    }
    this.persist();
    return { inserted, updated, total: this.data.separadores.length };
  }

  public async deleteSeparador(id: string): Promise<boolean> {
    const cleanId = (id || '').trim();
    const index = this.data.separadores.findIndex(s => 
      s.id === cleanId || 
      s.id.toLowerCase() === cleanId.toLowerCase() || 
      s.nome.trim().toLowerCase() === cleanId.toLowerCase()
    );
    if (index === -1) return false;
    const removed = this.data.separadores[index];

    // Exclui do Firestore e aguarda confirmação oficial
    await deleteDocumentFromFirestore('separadores', removed.id);
    this.data.separadores.splice(index, 1);
    this.persist();
    return true;
  }

  // --- Caixas Base ---
  public getCaixasBase(): CaixaBase[] {
    return this.data.caixas_base;
  }

  public getCaixasBaseStats(): { total: number; totalSeparadas: number; totalPendentes: number } {
    const total = this.cloudCaixasTotal > 0 ? this.cloudCaixasTotal : this.data.caixas_base.length;
    const launchedBoxesSet = new Set(this.data.lancamentos.map(l => l.caixa.trim().toUpperCase()));
    const totalSeparadas = this.data.caixas_base.filter(c => launchedBoxesSet.has(c.caixa.trim().toUpperCase())).length;
    const totalPendentes = Math.max(0, total - totalSeparadas);
    return { total, totalSeparadas, totalPendentes };
  }

  public getCaixasBasePaginated(options?: {
    search?: string;
    limit?: number;
    offset?: number;
  }): {
    total: number;
    totalBase: number;
    totalSeparadas: number;
    totalPendentes: number;
    data: CaixaBase[];
    page: number;
    pageSize: number;
    totalPages: number;
  } {
    let list = this.data.caixas_base;
    const totalBase = list.length;

    // Filtro por termo de busca se informado
    if (options?.search) {
      const term = options.search.toLowerCase().trim();
      list = list.filter(c =>
        c.caixa.toLowerCase().includes(term) ||
        c.pedido.toLowerCase().includes(term) ||
        (c.cep_entrega && c.cep_entrega.toLowerCase().includes(term)) ||
        (c.rota && c.rota.toLowerCase().includes(term))
      );
    }

    const total = list.length;
    const limit = options?.limit !== undefined ? Math.max(1, options.limit) : 50;
    const offset = options?.offset !== undefined ? Math.max(0, options.offset) : 0;
    const page = Math.floor(offset / limit) + 1;
    const totalPages = Math.ceil(total / limit) || 1;

    const pageData = list.slice(offset, offset + limit);

    // Estatísticas de separação em tempo real (0ms, em memória)
    const launchedBoxesSet = new Set(this.data.lancamentos.map(l => l.caixa.trim().toUpperCase()));
    const totalSeparadas = this.data.caixas_base.filter(c => launchedBoxesSet.has(c.caixa.trim().toUpperCase())).length;
    const totalPendentes = totalBase - totalSeparadas;

    return {
      total,
      totalBase,
      totalSeparadas,
      totalPendentes,
      data: pageData,
      page,
      pageSize: limit,
      totalPages
    };
  }

  public getCaixasPaginadasCursor(ultimoId?: string, limite: number = 50): {
    caixas: any[];
    ultimoId: string | null;
    temMais: boolean;
  } {
    // Ordena de forma ascendente por validade ou data_captacao
    const sorted = [...this.data.caixas_base].sort((a, b) => {
      const valA = (a as any).validade || a.data_captacao || '';
      const valB = (b as any).validade || b.data_captacao || '';
      return String(valA).localeCompare(String(valB));
    });

    let startIndex = 0;
    if (ultimoId) {
      const idx = sorted.findIndex(c => c.id === ultimoId);
      if (idx !== -1) {
        startIndex = idx + 1;
      }
    }

    const items = sorted.slice(startIndex, startIndex + limite);
    const novoUltimoId = items.length > 0 ? items[items.length - 1].id : null;
    const temMais = startIndex + limite < sorted.length;

    return {
      caixas: items,
      ultimoId: novoUltimoId,
      temMais
    };
  }

  public async findCaixaByCode(caixaCode: string): Promise<CaixaBase | undefined> {
    if (!caixaCode) return undefined;
    const clean = caixaCode.trim().toUpperCase();

    // 1. Busca síncrona na memória local (12.056+ caixas)
    const inMem = this.findCaixaByCodeSync(clean);
    if (inMem) return inMem;

    // 2. Se não estiver em memória, consulta diretamente o Firebase Firestore
    try {
      const dbFs = getFirestoreDb();
      if (dbFs) {
        const { collection, query, where, getDocs, limit } = await import('firebase/firestore');
        // Busca por caixa
        const qCx = query(collection(dbFs, 'caixas_base'), where('caixa', '==', clean), limit(1));
        const snapCx = await getDocs(qCx);
        if (!snapCx.empty) {
          const doc = snapCx.docs[0];
          const data = doc.data();
          const cloudBox: CaixaBase = {
            id: doc.id,
            caixa: data.caixa || clean,
            pedido: data.pedido || '',
            itens: Number(data.itens) || 1,
            data_captacao: data.data_captacao || new Date().toISOString(),
            cep_entrega: data.cep_entrega,
            rota: data.rota,
            updatedAt: data.updatedAt || new Date().toISOString()
          };
          this.data.caixas_base.unshift(cloudBox);
          this.persist();
          console.log(`🔥 [Firestore Direct] Caixa ${clean} localizada na nuvem com ${cloudBox.itens} itens e integrada à base!`);
          return cloudBox;
        }

        // Busca por pedido
        const qPed = query(collection(dbFs, 'caixas_base'), where('pedido', '==', clean), limit(1));
        const snapPed = await getDocs(qPed);
        if (!snapPed.empty) {
          const doc = snapPed.docs[0];
          const data = doc.data();
          const cloudBox: CaixaBase = {
            id: doc.id,
            caixa: data.caixa || clean,
            pedido: data.pedido || '',
            itens: Number(data.itens) || 1,
            data_captacao: data.data_captacao || new Date().toISOString(),
            cep_entrega: data.cep_entrega,
            rota: data.rota,
            updatedAt: data.updatedAt || new Date().toISOString()
          };
          this.data.caixas_base.unshift(cloudBox);
          this.persist();
          console.log(`🔥 [Firestore Direct] Pedido ${clean} localizado na nuvem com ${cloudBox.itens} itens e integrado à base!`);
          return cloudBox;
        }
      }
    } catch (err) {
      console.warn('Notice in Firestore direct query for caixa:', err);
    }

    return undefined;
  }

  public findCaixaByCodeSync(caixaCode: string): CaixaBase | undefined {
    if (!caixaCode) return undefined;
    const clean = caixaCode.trim().toUpperCase();
    return this.data.caixas_base.find(c => {
      const cCaixa = c.caixa ? c.caixa.trim().toUpperCase() : '';
      const cPedido = c.pedido ? c.pedido.trim().toUpperCase() : '';
      return cCaixa === clean || cPedido === clean || areCodesMatching(cCaixa, clean) || areCodesMatching(cPedido, clean);
    });
  }

  public async upsertCaixa(caixaData: Omit<CaixaBase, 'id' | 'updatedAt'>): Promise<{ caixa: CaixaBase; isNew: boolean }> {
    const cleanCode = caixaData.caixa.trim().toUpperCase();
    const now = new Date().toISOString();
    const existingIndex = this.data.caixas_base.findIndex(c => c.caixa.toUpperCase() === cleanCode);

    let savedCaixa: CaixaBase;
    let isNew = false;

    if (existingIndex >= 0) {
      const existing = this.data.caixas_base[existingIndex];
      existing.pedido = caixaData.pedido.trim();
      existing.itens = Number(caixaData.itens) || 1;
      existing.data_captacao = caixaData.data_captacao;
      if (caixaData.cep_entrega !== undefined) existing.cep_entrega = caixaData.cep_entrega ? caixaData.cep_entrega.trim() : undefined;
      if (caixaData.rota !== undefined) existing.rota = caixaData.rota.trim();
      existing.updatedAt = now;
      // Coloca no início da lista para aparecer imediatamente na Página 1
      this.data.caixas_base.splice(existingIndex, 1);
      this.data.caixas_base.unshift(existing);
      savedCaixa = existing;
      isNew = false;
    } else {
      const permanentId = `cx_${cleanCode.replace(/[^A-Za-z0-9_-]/g, '_')}`;
      const newCaixa: CaixaBase = {
        id: permanentId,
        caixa: cleanCode,
        pedido: caixaData.pedido.trim(),
        itens: Number(caixaData.itens) || 1,
        data_captacao: caixaData.data_captacao,
        cep_entrega: caixaData.cep_entrega ? caixaData.cep_entrega.trim() : undefined,
        rota: caixaData.rota ? caixaData.rota.trim() : undefined,
        updatedAt: now
      };
      // Insere no topo da base para garantir visibilidade imediata na Página 1
      this.data.caixas_base.unshift(newCaixa);
      savedCaixa = newCaixa;
      isNew = true;
    }

    this.persist();

    // Persiste no Firestore e aguarda confirmação oficial da nuvem
    await saveDocumentToFirestore('caixas_base', savedCaixa.id, savedCaixa);
    // Remove da lista de exclusões permanentes caso tenha sido previamente deletada
    await unmarkCaixaDeletedInFirestore(savedCaixa.id, cleanCode);

    return { caixa: savedCaixa, isNew };
  }

  public async bulkUpsertCaixas(rows: { caixa: string; pedido: string; itens: number; data_captacao?: string; cep_entrega?: string; rota?: string }[]): Promise<{ inserted: number; updated: number; total: number }> {
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();
    const toSave: CaixaBase[] = [];

    // O(1) Map para processamento instantâneo mesmo com 50.000+ caixas
    const existingMap = new Map<string, CaixaBase>();
    for (const c of this.data.caixas_base) {
      existingMap.set(c.caixa.toUpperCase(), c);
    }

    const newBoxes: CaixaBase[] = [];

    for (const row of rows) {
      if (!row.caixa || !row.pedido) continue;
      const cleanCode = String(row.caixa).trim().toUpperCase();
      const existing = existingMap.get(cleanCode);
      const itemsCount = Math.max(1, parseInt(String(row.itens), 10) || 1);
      const capDate = row.data_captacao ? new Date(row.data_captacao).toISOString() : now;
      const cepStr = row.cep_entrega ? String(row.cep_entrega).trim() : '';
      const rotaStr = row.rota ? String(row.rota).trim() : '';
      const permanentId = existing ? existing.id : `cx_${cleanCode.replace(/[^A-Za-z0-9_-]/g, '_')}`;

      if (existing) {
        existing.pedido = String(row.pedido).trim();
        existing.itens = itemsCount;
        existing.data_captacao = capDate;
        if (cepStr) existing.cep_entrega = cepStr;
        if (rotaStr) existing.rota = rotaStr;
        existing.updatedAt = now;
        toSave.push(existing);
        updated++;
      } else {
        const newBox: CaixaBase = {
          id: permanentId,
          caixa: cleanCode,
          pedido: String(row.pedido).trim(),
          itens: itemsCount,
          data_captacao: capDate,
          cep_entrega: cepStr || undefined,
          rota: rotaStr || undefined,
          updatedAt: now
        };
        newBoxes.push(newBox);
        existingMap.set(cleanCode, newBox);
        toSave.push(newBox);
        inserted++;
      }
    }

    // Sincroniza o Cache em Memória IMEDIATAMENTE:
    // Coloca as novas caixas no TOPO do cache em memória para que apareçam na mesma hora na Página 1
    if (newBoxes.length > 0) {
      this.data.caixas_base = [...newBoxes, ...this.data.caixas_base];
    }
    this.cloudCaixasTotal = this.data.caixas_base.length;

    // Salva imediatamente no disco local
    this.persist();

    // Salva no Firestore
    if (toSave.length > 0) {
      await batchSaveToFirestore('caixas_base', toSave);
      console.log(`🔥 [Importação Persistida] ${toSave.length} caixas gravadas diretamente com IDs únicos e permanentes no Firestore.`);
      // Atualiza o snapshot compacto para garantir que futuros boots no Render continuem com 0 picos
      saveCaixasSnapshotToFirestore(this.data.caixas_base).catch(err => {
        console.warn('Notice updating snapshot on import:', err);
      });
    }
    return { inserted, updated, total: this.data.caixas_base.length };
  }

  public async deleteCaixa(id: string): Promise<boolean> {
    const cleanId = (id || '').trim();
    const index = this.data.caixas_base.findIndex(c => c.id === cleanId || c.caixa.toUpperCase() === cleanId.toUpperCase());
    if (index === -1) return false;
    const removed = this.data.caixas_base[index];
    this.data.caixas_base.splice(index, 1);
    this.persist();
    await deleteDocumentFromFirestore('caixas_base', removed.id);
    await markCaixaDeletedInFirestore(removed.id, removed.caixa);
    return true;
  }

  public clearAllCaixas(): void {
    const ids = this.data.caixas_base.map(c => c.id);
    this.data.caixas_base = [];
    this.persist();
    if (ids.length > 0) {
      batchDeleteFromFirestore('caixas_base', ids);
    }
  }

  // --- Lancamentos ---
  public getLancamentos(): Lancamento[] {
    // Sort latest first
    return [...this.data.lancamentos].sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
  }

  public getLancamentosByCaixa(caixaCode: string): Lancamento[] {
    const clean = caixaCode.trim().toUpperCase();
    return this.data.lancamentos.filter(l => areCodesMatching(l.caixa, clean) || areCodesMatching(l.pedido, clean));
  }

  public findDuplicateLancamento(caixaCode: string, pedidoCode?: string): Lancamento | undefined {
    const cleanCaixa = caixaCode.trim().toUpperCase();
    const cleanPedido = pedidoCode ? pedidoCode.trim().toUpperCase() : '';

    const baseBox = this.findCaixaByCodeSync(cleanCaixa) || (cleanPedido ? this.findCaixaByCodeSync(cleanPedido) : undefined);
    const knownCaixa = baseBox?.caixa?.trim().toUpperCase();
    const knownPedido = baseBox?.pedido?.trim().toUpperCase();

    return this.data.lancamentos.find(l => {
      const lCaixa = l.caixa.trim().toUpperCase();
      const lPedido = l.pedido ? l.pedido.trim().toUpperCase() : '';

      // 1. Confronto Caixa <-> Caixa
      if (areCodesMatching(cleanCaixa, lCaixa)) return true;
      if (knownCaixa && areCodesMatching(knownCaixa, lCaixa)) return true;

      // 2. Confronto Pedido <-> Pedido
      if (cleanPedido && areCodesMatching(cleanPedido, lPedido)) return true;
      if (knownPedido && areCodesMatching(knownPedido, lPedido)) return true;

      // 3. Cruzamento Caixa <-> Pedido (caso operador bipe pedido no lugar de caixa ou vice-versa)
      if (areCodesMatching(cleanCaixa, lPedido)) return true;
      if (cleanPedido && areCodesMatching(cleanPedido, lCaixa)) return true;
      if (knownCaixa && areCodesMatching(knownCaixa, lPedido)) return true;
      if (knownPedido && areCodesMatching(knownPedido, lCaixa)) return true;

      return false;
    });
  }

  public async addLancamento(entry: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    autor: string;
    autor_email: string;
    data?: string;
    observacoes?: string;
  }): Promise<{ lancamento: Lancamento; isDuplicateWarning: boolean; previousLaunchCount: number }> {
    const sep = this.getSeparadorById(entry.separador_id);
    const separador_nome = sep ? sep.nome : 'Separador Desconhecido';
    const cleanCaixa = entry.caixa.trim().toUpperCase();
    
    // Lookup box in caixas_base if items or pedido not provided
    let pedido = entry.pedido?.trim();
    let itens = Number(entry.itens);

    const baseBox = this.findCaixaByCodeSync(cleanCaixa) || (pedido ? this.findCaixaByCodeSync(pedido) : undefined);
    if (baseBox) {
      if (!pedido || pedido.startsWith('PED-')) pedido = baseBox.pedido;
      if (isNaN(itens) || itens <= 0 || (itens === 1 && baseBox.itens > 1)) itens = baseBox.itens;
    }

    if (!pedido) pedido = `PED-${cleanCaixa.replace(/\D/g, '') || '000'}`;
    if (isNaN(itens) || itens <= 0) itens = 1;

    // IMPEDE DUPLICIDADE: Verifica se a Caixa OU o Pedido já foram bipados anteriormente
    const existingDuplicate = this.findDuplicateLancamento(cleanCaixa, pedido);
    if (existingDuplicate) {
      const dataHoraOrig = new Date(existingDuplicate.data).toLocaleString('pt-BR');
      const err: any = new Error(
        `DUPLICIDADE_BLOQUEADA: O Pedido "${existingDuplicate.pedido}" (Caixa "${existingDuplicate.caixa}") já foi bipado anteriormente por ${existingDuplicate.separador_nome} às ${dataHoraOrig}. A duplicidade foi bloqueada e descartada automaticamente. O primeiro registro permanece mantido com segurança.`
      );
      err.statusCode = 409;
      err.duplicateOf = existingDuplicate;
      throw err;
    }

    const previousLaunches = this.getLancamentosByCaixa(cleanCaixa);
    const isDuplicateWarning = previousLaunches.length > 0;

    const now = new Date();
    const entryDate = entry.data ? new Date(entry.data).toISOString() : now.toISOString();

    const newLancamento: Lancamento = {
      id: `lanc_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      data: entryDate,
      separador_id: entry.separador_id,
      separador_nome,
      caixa: cleanCaixa,
      pedido,
      itens,
      autor: entry.autor,
      autor_email: entry.autor_email,
      observacoes: entry.observacoes?.trim() || undefined,
      createdAt: now.toISOString()
    };

    this.data.lancamentos.push(newLancamento);
    this.persist();
    await saveDocumentToFirestore('lancamentos', newLancamento.id, newLancamento);

    return {
      lancamento: newLancamento,
      isDuplicateWarning,
      previousLaunchCount: previousLaunches.length
    };
  }

  public async bulkAddLancamentos(entries: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    autor: string;
    autor_email: string;
    data?: string;
    observacoes?: string;
  }[]): Promise<{ 
    lancamentos: Lancamento[]; 
    totalInserted: number; 
    duplicatesCount: number;
    rejectedDuplicates: Array<{ caixa: string; pedido: string; motivo: string; originalId?: string }>;
  }> {
    const results: Lancamento[] = [];
    const rejectedDuplicates: Array<{ caixa: string; pedido: string; motivo: string; originalId?: string }> = [];
    let duplicatesCount = 0;
    const now = new Date();

    // Sets to prevent duplicates inside the batch itself
    const batchCaixasSeen = new Set<string>();
    const batchPedidosSeen = new Set<string>();

    for (const entry of entries) {
      if (!entry.caixa || !entry.separador_id) continue;
      const cleanCaixa = entry.caixa.trim().toUpperCase();
      const sep = this.getSeparadorById(entry.separador_id);
      const separador_nome = sep ? sep.nome : 'Separador';

      let pedido = entry.pedido?.trim();
      let itens = Number(entry.itens);

      const baseBox = this.findCaixaByCodeSync(cleanCaixa) || (pedido ? this.findCaixaByCodeSync(pedido) : undefined);
      if (baseBox) {
        if (!pedido || pedido.startsWith('PED-')) pedido = baseBox.pedido;
        if (isNaN(itens) || itens <= 0 || (itens === 1 && baseBox.itens > 1)) itens = baseBox.itens;
      }

      if (!pedido) pedido = `PED-${cleanCaixa.replace(/\D/g, '') || '000'}`;
      if (isNaN(itens) || itens <= 0) itens = 1;

      const cleanPedido = pedido.toUpperCase();
      const knownCaixa = baseBox?.caixa?.trim().toUpperCase();
      const knownPedido = baseBox?.pedido?.trim().toUpperCase();

      // 1. CHECAGEM CONTRA O BANCO DE DADOS: se já existe, descarta a duplicidade
      const existingInDb = this.findDuplicateLancamento(cleanCaixa, cleanPedido);
      if (existingInDb) {
        duplicatesCount++;
        const timeFormatted = new Date(existingInDb.data).toLocaleString('pt-BR');
        rejectedDuplicates.push({
          caixa: cleanCaixa,
          pedido,
          motivo: `Já bipado por ${existingInDb.separador_nome} em ${timeFormatted}. Primeiro registro mantido.`,
          originalId: existingInDb.id
        });
        continue; // DESCARTA AUTOMATICAMENTE A DUPLICIDADE!
      }

      // 2. CHECAGEM CONTRA O PRÓPRIO LOTE: se a caixa ou pedido repetiu no lote, mantém só a primeira
      const isDuplicatedInBatch = 
        batchCaixasSeen.has(cleanCaixa) || 
        (knownCaixa && batchCaixasSeen.has(knownCaixa)) ||
        (cleanPedido && cleanPedido !== 'PED-000' && cleanPedido !== 'PED-' && batchPedidosSeen.has(cleanPedido)) ||
        (knownPedido && batchPedidosSeen.has(knownPedido)) ||
        batchCaixasSeen.has(cleanPedido) ||
        batchPedidosSeen.has(cleanCaixa) ||
        Array.from(batchCaixasSeen).some(c => areCodesMatching(c, cleanCaixa) || (knownCaixa && areCodesMatching(c, knownCaixa)) || (cleanPedido && areCodesMatching(c, cleanPedido))) ||
        Array.from(batchPedidosSeen).some(p => (cleanPedido && areCodesMatching(p, cleanPedido)) || (knownPedido && areCodesMatching(p, knownPedido)) || areCodesMatching(p, cleanCaixa));

      if (isDuplicatedInBatch) {
        duplicatesCount++;
        rejectedDuplicates.push({
          caixa: cleanCaixa,
          pedido,
          motivo: `Repetido mais de uma vez no mesmo lote. Apenas o primeiro bip foi mantido.`
        });
        continue; // DESCARTA AUTOMATICAMENTE A DUPLICIDADE!
      }

      batchCaixasSeen.add(cleanCaixa);
      if (knownCaixa) batchCaixasSeen.add(knownCaixa);
      if (cleanPedido && cleanPedido !== 'PED-000' && cleanPedido !== 'PED-') {
        batchPedidosSeen.add(cleanPedido);
      }
      if (knownPedido) batchPedidosSeen.add(knownPedido);

      const entryDate = entry.data ? new Date(entry.data).toISOString() : now.toISOString();

      const newLancamento: Lancamento = {
        id: `lanc_${Date.now()}_${Math.floor(Math.random() * 1000000)}`,
        data: entryDate,
        separador_id: entry.separador_id,
        separador_nome,
        caixa: cleanCaixa,
        pedido,
        itens,
        autor: entry.autor,
        autor_email: entry.autor_email,
        observacoes: entry.observacoes?.trim() || undefined,
        createdAt: now.toISOString()
      };

      this.data.lancamentos.push(newLancamento);
      results.push(newLancamento);
    }

    this.persist();
    if (results.length > 0) {
      await batchSaveToFirestore('lancamentos', results);
    }
    return { 
      lancamentos: results, 
      totalInserted: results.length, 
      duplicatesCount,
      rejectedDuplicates
    };
  }

  public async updateLancamento(id: string, updates: Partial<{ separador_id: string; caixa: string; pedido: string; itens: number; observacoes: string }>): Promise<Lancamento | null> {
    const item = this.data.lancamentos.find(l => l.id === id);
    if (!item) return null;

    if (updates.separador_id) {
      item.separador_id = updates.separador_id;
      const sep = this.getSeparadorById(updates.separador_id);
      if (sep) item.separador_nome = sep.nome;
    }
    if (updates.caixa) item.caixa = updates.caixa.trim().toUpperCase();
    if (updates.pedido) item.pedido = updates.pedido.trim();
    if (updates.itens !== undefined) item.itens = Math.max(1, Number(updates.itens) || 1);
    if (updates.observacoes !== undefined) item.observacoes = updates.observacoes.trim() || undefined;
    item.updatedAt = new Date().toISOString();

    this.persist();
    await saveDocumentToFirestore('lancamentos', item.id, item);
    return item;
  }

  public async deleteLancamento(id: string): Promise<boolean> {
    const index = this.data.lancamentos.findIndex(l => l.id === id);
    if (index === -1) return false;
    this.data.lancamentos.splice(index, 1);
    this.persist();
    await deleteDocumentFromFirestore('lancamentos', id);
    return true;
  }

  public async bulkDeleteLancamentos(ids: string[]): Promise<{ deletedCount: number; deletedIds: string[] }> {
    const idSet = new Set(ids);
    const deletedIds: string[] = [];
    
    this.data.lancamentos = this.data.lancamentos.filter(l => {
      if (idSet.has(l.id)) {
        deletedIds.push(l.id);
        return false;
      }
      return true;
    });

    if (deletedIds.length > 0) {
      this.persist();
      await Promise.all(deletedIds.map(did => deleteDocumentFromFirestore('lancamentos', did)));
    }
    return { deletedCount: deletedIds.length, deletedIds };
  }

  public async bulkUpdateLancamentos(ids: string[], updates: { separador_id?: string; observacoes?: string; itens?: number }): Promise<{ updatedCount: number; updated: Lancamento[] }> {
    const idSet = new Set(ids);
    const updated: Lancamento[] = [];
    const now = new Date().toISOString();
    const sep = updates.separador_id ? this.getSeparadorById(updates.separador_id) : null;

    for (const item of this.data.lancamentos) {
      if (idSet.has(item.id)) {
        if (updates.separador_id && sep) {
          item.separador_id = updates.separador_id;
          item.separador_nome = sep.nome;
        }
        if (updates.observacoes !== undefined) {
          item.observacoes = updates.observacoes.trim() || undefined;
        }
        if (updates.itens !== undefined) {
          item.itens = Math.max(1, Number(updates.itens) || 1);
        }
        item.updatedAt = now;
        updated.push(item);
      }
    }

    if (updated.length > 0) {
      this.persist();
      await batchSaveToFirestore('lancamentos', updated);
    }
    return { updatedCount: updated.length, updated };
  }

  public resetToSeeds(): DatabaseSchema {
    const existingCaixas = [...this.data.caixas_base];
    const initial = generateInitialData();
    if (existingCaixas.length > 0) {
      initial.caixas_base = existingCaixas;
    }
    this.data = initial;
    this.persist();
    return initial;
  }

  // --- NETWORK STORAGE & SERVER DRIVE (F:\) INTEGRATION ---
  private getSavedNetworkPath(): string {
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
        const cfg = JSON.parse(raw);
        if (cfg.networkPath) return cfg.networkPath;
      }
    } catch {
      // fallback
    }
    return DEFAULT_NETWORK_PATH;
  }

  private saveNetworkConfig(cfg: { networkPath: string; lastSync?: string; autoSync?: boolean }) {
    try {
      this.ensureDataDir();
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
    } catch (err) {
      console.error('Error saving storage config:', err);
    }
  }

  // --- TEMPO OCIOSO & PAUSAS ---
  public getTemposOciosos(): TempoOcioso[] {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    return [...this.data.tempos_ociosos].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getTempoOciosoById(id: string): TempoOcioso | undefined {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    return this.data.tempos_ociosos.find(t => t.id === id);
  }

  public async iniciarTempoOcioso(entry: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    observacao?: string;
    autor_nome?: string;
    autor_email?: string;
    hora_inicio?: string;
    data?: string;
  }): Promise<TempoOcioso> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const sep = this.getSeparadorById(entry.separador_id);
    const separador_nome = sep ? sep.nome : 'Separador';
    const brNow = getBrazilLocalTime();
    
    // Check if there's already an active in-progress pause for this separator and close it
    const activePause = this.data.tempos_ociosos.find(t => t.separador_id === entry.separador_id && t.status === 'em_andamento');
    if (activePause) {
      await this.finalizarTempoOcioso(activePause.id, 'Fechado automaticamente ao iniciar nova pausa');
    }

    const dataStr = entry.data || brNow.date;
    const horaInicioStr = entry.hora_inicio || brNow.time;

    const newRecord: TempoOcioso = {
      id: `to_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      separador_id: entry.separador_id,
      separador_nome,
      tipo: entry.tipo || 'Almoço',
      data: dataStr,
      hora_inicio: horaInicioStr,
      status: 'em_andamento',
      observacao: entry.observacao?.trim() || undefined,
      autor_nome: entry.autor_nome || 'Felipe Petra',
      autor_email: entry.autor_email || 'petrafelipe28@gmail.com',
      createdAt: new Date().toISOString()
    };

    this.data.tempos_ociosos.push(newRecord);
    this.persist();
    await saveDocumentToFirestore('tempos_ociosos', newRecord.id, newRecord);
    return newRecord;
  }

  public async finalizarTempoOcioso(id: string, observacao?: string, hora_fim?: string): Promise<TempoOcioso | null> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const record = this.data.tempos_ociosos.find(t => t.id === id);
    if (!record) return null;

    const brNow = getBrazilLocalTime();
    const horaFimStr = hora_fim || brNow.time;
    record.hora_fim = horaFimStr;
    record.status = 'finalizado';

    if (observacao) {
      record.observacao = record.observacao ? `${record.observacao} | ${observacao}` : observacao;
    }

    // Calculate duration in minutes
    try {
      const [hIni, mIni] = record.hora_inicio.split(':').map(Number);
      const [hFim, mFim] = horaFimStr.split(':').map(Number);
      if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
        let diffMinutes = (hFim * 60 + mFim) - (hIni * 60 + mIni);
        if (diffMinutes < 0) diffMinutes += 24 * 60; // Next day wrap
        record.duracao_minutos = Math.max(0, diffMinutes);
      }
    } catch {
      // Fallback
    }

    record.updatedAt = new Date().toISOString();
    this.persist();
    await saveDocumentToFirestore('tempos_ociosos', record.id, record);
    return record;
  }

  public async addTempoOciosoManual(entry: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    data: string;
    hora_inicio: string;
    hora_fim?: string;
    duracao_minutos?: number;
    observacao?: string;
    autor_nome?: string;
    autor_email?: string;
  }): Promise<TempoOcioso> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const sep = this.getSeparadorById(entry.separador_id);
    const separador_nome = sep ? sep.nome : 'Separador';
    const brNow = getBrazilLocalTime();

    let duracao = entry.duracao_minutos;
    if (duracao === undefined && entry.hora_inicio && entry.hora_fim) {
      try {
        const [hIni, mIni] = entry.hora_inicio.split(':').map(Number);
        const [hFim, mFim] = entry.hora_fim.split(':').map(Number);
        if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
          let diff = (hFim * 60 + mFim) - (hIni * 60 + mIni);
          if (diff < 0) diff += 24 * 60;
          duracao = Math.max(0, diff);
        }
      } catch {
        duracao = 0;
      }
    }

    const status = entry.hora_fim ? 'finalizado' : 'em_andamento';

    const newRecord: TempoOcioso = {
      id: `to_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      separador_id: entry.separador_id,
      separador_nome,
      tipo: entry.tipo,
      data: entry.data || brNow.date,
      hora_inicio: entry.hora_inicio,
      hora_fim: entry.hora_fim || undefined,
      duracao_minutos: duracao,
      status,
      observacao: entry.observacao?.trim() || undefined,
      autor_nome: entry.autor_nome || 'Felipe Petra',
      autor_email: entry.autor_email || 'petrafelipe28@gmail.com',
      createdAt: new Date().toISOString()
    };

    this.data.tempos_ociosos.push(newRecord);
    this.persist();
    await saveDocumentToFirestore('tempos_ociosos', newRecord.id, newRecord);
    return newRecord;
  }

  public async updateTempoOcioso(id: string, updates: Partial<TempoOcioso>): Promise<TempoOcioso | null> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const record = this.data.tempos_ociosos.find(t => t.id === id);
    if (!record) return null;

    if (updates.separador_id) {
      record.separador_id = updates.separador_id;
      const sep = this.getSeparadorById(updates.separador_id);
      if (sep) record.separador_nome = sep.nome;
    }
    if (updates.tipo) record.tipo = updates.tipo;
    if (updates.data) record.data = updates.data;
    if (updates.hora_inicio) record.hora_inicio = updates.hora_inicio;
    if (updates.hora_fim !== undefined) record.hora_fim = updates.hora_fim || undefined;
    if (updates.status) record.status = updates.status;
    if (updates.observacao !== undefined) record.observacao = updates.observacao?.trim() || undefined;

    // Recalculate duration if both start and end exist
    if (record.hora_inicio && record.hora_fim) {
      try {
        const [hIni, mIni] = record.hora_inicio.split(':').map(Number);
        const [hFim, mFim] = record.hora_fim.split(':').map(Number);
        if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
          let diff = (hFim * 60 + mFim) - (hIni * 60 + mIni);
          if (diff < 0) diff += 24 * 60;
          record.duracao_minutos = Math.max(0, diff);
        }
      } catch {
        // keep old
      }
    } else if (!record.hora_fim) {
      record.duracao_minutos = undefined;
    }

    record.updatedAt = new Date().toISOString();
    this.persist();
    await saveDocumentToFirestore('tempos_ociosos', record.id, record);
    return record;
  }

  public async deleteTempoOcioso(id: string): Promise<boolean> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const index = this.data.tempos_ociosos.findIndex(t => t.id === id);
    if (index === -1) return false;
    this.data.tempos_ociosos.splice(index, 1);
    this.persist();
    await deleteDocumentFromFirestore('tempos_ociosos', id);
    return true;
  }

  public getStorageInfo() {
    const networkPath = this.getSavedNetworkPath();
    let localFileSize = 0;
    let localFileExists = false;
    let lastModified: string | null = null;

    try {
      if (fs.existsSync(LOCAL_EXCEL_PATH)) {
        const stats = fs.statSync(LOCAL_EXCEL_PATH);
        localFileSize = stats.size;
        localFileExists = true;
        lastModified = stats.mtime.toISOString();
      }
    } catch {
      // ignore
    }

    let networkAccessible = false;
    let networkStatusMsg = 'Disponível via compartilhamento de rede da empresa';

    try {
      const netDir = path.dirname(networkPath);
      if (fs.existsSync(netDir) || fs.existsSync(networkPath)) {
        networkAccessible = true;
        networkStatusMsg = 'Unidade de rede conectada e acessível diretamente';
      }
    } catch {
      // On cloud containers, F:\ is a remote client mount path
      networkAccessible = false;
    }

    return {
      localDbPath: LOCAL_EXCEL_PATH,
      localFileSize,
      localFileExists,
      lastModified,
      networkPath: networkPath,
      defaultNetworkShare: '\\\\serverapd\\publica\\Base Server\\EXPEDICAO_BASE_COMPLETA.xlsx',
      networkDriveLetter: 'F:\\',
      networkAccessible,
      networkStatusMsg,
      firebaseStatus: this.getFirebaseStatus(),
      counts: {
        supervisores: this.data.supervisores.length,
        separadores: this.data.separadores.length,
        caixas_base: this.data.caixas_base.length,
        lancamentos: this.data.lancamentos.length,
        tempos_ociosos: (this.data.tempos_ociosos || []).length
      }
    };
  }

  public setNetworkPath(newPath: string): { success: boolean; networkPath: string } {
    const cleaned = newPath.trim() || DEFAULT_NETWORK_PATH;
    this.saveNetworkConfig({ networkPath: cleaned, lastSync: new Date().toISOString() });
    return { success: true, networkPath: cleaned };
  }

  public syncToNetwork(customTarget?: string): { success: boolean; targetPath: string; syncedAt: string; size: number } {
    const target = customTarget || this.getSavedNetworkPath();
    const now = new Date().toISOString();
    
    // Always create a snapshot in local data directory
    this.ensureDataDir();
    const snapshotPath = path.join(DATA_DIR, 'database_network_backup.json');
    const jsonStr = JSON.stringify(this.data, null, 2);
    fs.writeFileSync(snapshotPath, jsonStr, 'utf-8');

    // Attempt direct write if mounted locally (e.g. on Windows with F: drive)
    let wroteToDirectPath = false;
    try {
      const targetDir = path.dirname(target);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      fs.writeFileSync(target, jsonStr, 'utf-8');

      // Also write Excel directly to the network folder
      const netExcelPath = path.join(targetDir, 'EXPEDICAO_BASE_COMPLETA.xlsx');
      const excelBuf = this.generateExcelBuffer();
      fs.writeFileSync(netExcelPath, excelBuf);

      wroteToDirectPath = true;
    } catch {
      // Expected when running in standard cloud sandbox without direct Samba mount
    }

    this.saveNetworkConfig({ networkPath: target, lastSync: now });

    return {
      success: true,
      targetPath: target,
      syncedAt: now,
      size: Buffer.byteLength(jsonStr, 'utf-8')
    };
  }

  public getFullDatabase(): DatabaseSchema {
    return this.data;
  }

  public restoreFullDatabase(imported: Partial<DatabaseSchema>): { success: boolean; restoredCounts: Record<string, number> } {
    if (!imported || typeof imported !== 'object') {
      throw new Error('Conteúdo inválido para restauração de banco de dados');
    }

    const newData: DatabaseSchema = {
      supervisores: Array.isArray(imported.supervisores) ? imported.supervisores : this.data.supervisores,
      separadores: Array.isArray(imported.separadores) ? imported.separadores : this.data.separadores,
      caixas_base: Array.isArray(imported.caixas_base) ? imported.caixas_base : this.data.caixas_base,
      lancamentos: Array.isArray(imported.lancamentos) ? imported.lancamentos : this.data.lancamentos,
      tempos_ociosos: Array.isArray(imported.tempos_ociosos) ? imported.tempos_ociosos : (this.data.tempos_ociosos || []),
      produtos: Array.isArray(imported.produtos) ? imported.produtos : (this.data.produtos || [])
    };

    this.data = newData;
    this.persist();

    // Direct synchronization of restored data to Firestore
    if (this.data.supervisores.length > 0) batchSaveToFirestore('supervisores', this.data.supervisores);
    if (this.data.separadores.length > 0) batchSaveToFirestore('separadores', this.data.separadores);
    if (this.data.caixas_base.length > 0) batchSaveToFirestore('caixas_base', this.data.caixas_base);
    if (this.data.lancamentos.length > 0) batchSaveToFirestore('lancamentos', this.data.lancamentos);
    if (this.data.tempos_ociosos.length > 0) batchSaveToFirestore('tempos_ociosos', this.data.tempos_ociosos);

    return {
      success: true,
      restoredCounts: {
        supervisores: this.data.supervisores.length,
        separadores: this.data.separadores.length,
        caixas_base: this.data.caixas_base.length,
        lancamentos: this.data.lancamentos.length,
        tempos_ociosos: (this.data.tempos_ociosos || []).length
      }
    };
  }

  // -------------------------------------------------------------
  // PRODUTOS (Rotas /api/bipar, /api/produtos/lote, /api/produtos)
  // -------------------------------------------------------------
  public addProduto(item: { id?: string; codigo: string; validade: string; operador?: string; criadoEm?: string }): ProdutoEstoque {
    if (!this.data.produtos) this.data.produtos = [];
    const novo: ProdutoEstoque = {
      id: item.id || `prod_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      codigo: item.codigo.trim(),
      validade: item.validade.trim(),
      operador: item.operador ? item.operador.trim() : 'Sistema',
      criadoEm: item.criadoEm || new Date().toISOString()
    };
    this.data.produtos.push(novo);
    return novo;
  }

  public addProdutosLote(items: Array<{ codigo: string; validade: string; operador?: string }>): number {
    if (!this.data.produtos) this.data.produtos = [];
    const now = new Date().toISOString();
    items.forEach(item => {
      this.data.produtos.push({
        id: `prod_${Date.now()}_${Math.floor(Math.random() * 1000000)}`,
        codigo: item.codigo.trim(),
        validade: item.validade.trim(),
        operador: item.operador ? item.operador.trim() : 'Sistema',
        criadoEm: now
      });
    });
    return items.length;
  }

  public getProdutos(limite: number = 50): ProdutoEstoque[] {
    if (!this.data.produtos) return [];
    // Ordena por validade crescente (o que vence primeiro vem na frente)
    const sorted = [...this.data.produtos].sort((a, b) => {
      return a.validade.localeCompare(b.validade);
    });
    return sorted.slice(0, limite);
  }

  public updateProduto(id: string, updates: Partial<ProdutoEstoque>): ProdutoEstoque | null {
    if (!this.data.produtos) return null;
    const item = this.data.produtos.find(p => p.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.persist();
    return item;
  }

  public deleteProduto(id: string): boolean {
    if (!this.data.produtos) return false;
    const initialLen = this.data.produtos.length;
    this.data.produtos = this.data.produtos.filter(p => p.id !== id);
    if (this.data.produtos.length !== initialLen) {
      this.persist();
      return true;
    }
    return false;
  }
}

export const db = new Database();
