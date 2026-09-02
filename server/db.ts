import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { Supervisor, Separador, CaixaBase, Lancamento, TempoOcioso, TipoTempoOcioso } from '../src/types';

interface DatabaseSchema {
  supervisores: Supervisor[];
  separadores: Separador[];
  caixas_base: CaixaBase[];
  lancamentos: Lancamento[];
  tempos_ociosos: TempoOcioso[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'database.json');
const DEFAULT_NETWORK_PATH = process.env.NETWORK_DB_PATH || 'F:\\Base Server\\database.json';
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

const INITIAL_SUPERVISORES: Supervisor[] = [
  {
    id: 'sup_1',
    name: 'Carlos Mendonça',
    email: 'supervisor1@cdlog.com',
    cargo: 'Supervisor Geral de Operações',
    turno: 'Manhã',
    avatarColor: '#f59e0b', // Amber
    role: 'administrador',
    createdAt: '2026-01-10T06:00:00.000Z'
  },
  {
    id: 'sup_2',
    name: 'Mariana Duarte',
    email: 'supervisor2@cdlog.com',
    cargo: 'Supervisora de Expedição',
    turno: 'Tarde',
    avatarColor: '#10b981', // Green
    role: 'supervisor',
    createdAt: '2026-01-15T14:00:00.000Z'
  },
  {
    id: 'sup_3',
    name: 'Roberto Alves',
    email: 'supervisor3@cdlog.com',
    cargo: 'Líder Operacional de Logística',
    turno: 'Noite',
    avatarColor: '#6366f1', // Indigo
    role: 'supervisor',
    createdAt: '2026-01-20T22:00:00.000Z'
  }
];

function generateInitialData(): DatabaseSchema {
  const now = new Date();
  const todayStr = now.toISOString();

  // Create 22 separadores
  const separadores: Separador[] = INITIAL_SEPARADORES_NAMES.map((nome, index) => ({
    id: `sep_${index + 1}`,
    nome,
    ativo: index < 20, // 20 active, 2 inactive for testing
    createdAt: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: todayStr
  }));

  // Clean caixas_base by default so user has 0 dummy boxes and can create 1000+ caixas freely
  const caixas_base: CaixaBase[] = [];

  // Initial lancamentos empty by default
  const lancamentos: Lancamento[] = [];
  const activeSeparadores = separadores.filter(s => s.ativo);

  // Pre-seed some sample tempos ociosos (lunch & breaks)
  const tempos_ociosos: TempoOcioso[] = [
    {
      id: `to_${Date.now() - 3600000}_1`,
      separador_id: activeSeparadores[0]?.id || 'sep_1',
      separador_nome: activeSeparadores[0]?.nome || 'Carlos Eduardo Silva',
      tipo: 'Almoço',
      data: todayStr.split('T')[0],
      hora_inicio: '12:00:00',
      hora_fim: '13:00:00',
      duracao_minutos: 60,
      status: 'finalizado',
      observacao: 'Horário regular de almoço',
      autor_nome: 'Carlos Mendonça',
      autor_email: 'supervisor1@cdlog.com',
      createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString()
    },
    {
      id: `to_${Date.now() - 1800000}_2`,
      separador_id: activeSeparadores[1]?.id || 'sep_2',
      separador_nome: activeSeparadores[1]?.nome || 'Bruno Henrique Santos',
      tipo: 'Café / Lanche',
      data: todayStr.split('T')[0],
      hora_inicio: '10:15:00',
      hora_fim: '10:27:00',
      duracao_minutos: 12,
      status: 'finalizado',
      observacao: 'Pausa rápida matutina',
      autor_nome: 'Carlos Mendonça',
      autor_email: 'supervisor1@cdlog.com',
      createdAt: new Date(now.getTime() - 4 * 60 * 60 * 1000).toISOString()
    }
  ];

  return {
    supervisores: INITIAL_SUPERVISORES,
    separadores,
    caixas_base,
    lancamentos,
    tempos_ociosos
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

class Database {
  private data: DatabaseSchema;
  private isWriting = false;
  private writeQueue: (() => void)[] = [];

  constructor() {
    this.ensureDataDir();
    this.data = this.loadData();
  }

  private ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private loadData(): DatabaseSchema {
    try {
      if (fs.existsSync(DB_PATH)) {
        const fileContent = fs.readFileSync(DB_PATH, 'utf-8');
        const parsed = JSON.parse(fileContent);
        // Validate basic integrity
        if (parsed.supervisores && parsed.separadores && parsed.caixas_base && parsed.lancamentos) {
          let modified = false;

          if (!Array.isArray(parsed.tempos_ociosos)) {
            parsed.tempos_ociosos = [];
            modified = true;
          } else {
            // Sanitize durations: recalculate in clean minutes whenever start/end exist
            parsed.tempos_ociosos.forEach((t: TempoOcioso) => {
              if (t.hora_inicio && t.hora_fim) {
                try {
                  const [hIni, mIni] = t.hora_inicio.split(':').map(Number);
                  const [hFim, mFim] = t.hora_fim.split(':').map(Number);
                  if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
                    let diff = (hFim * 60 + mFim) - (hIni * 60 + mIni);
                    if (diff < 0) diff += 24 * 60;
                    if (t.duracao_minutos !== diff) {
                      t.duracao_minutos = diff;
                      modified = true;
                    }
                  }
                } catch {
                  // Ignore
                }
              }
            });
          }

          // Ensure cep_entrega is present on loaded caixas
          const ceps = ['04571-010', '13010-111', '03001-000', '30130-110', '20040-002', '80020-310', '89201-005', '90010-150'];
          parsed.caixas_base.forEach((c: CaixaBase, idx: number) => {
            if (!c.cep_entrega) {
              c.cep_entrega = ceps[idx % ceps.length];
              modified = true;
            }
          });

          // Ensure cargo and role are present on loaded supervisores
          const defaultCargos: Record<string, string> = {
            'sup_1': 'Supervisor Geral de Operações',
            'sup_2': 'Supervisora de Expedição',
            'sup_3': 'Líder Operacional de Logística'
          };
          parsed.supervisores.forEach((s: Supervisor) => {
            if (!s.cargo) {
              s.cargo = defaultCargos[s.id] || 'Supervisor de Operações';
              modified = true;
            }
            if (!s.role) {
              s.role = s.id === 'sup_1' ? 'administrador' : 'supervisor';
              modified = true;
            }
            if (!s.createdAt) {
              s.createdAt = new Date().toISOString();
              modified = true;
            }
          });

          if (modified) {
            this.saveDataDirect(parsed);
          }
          return parsed;
        }
      }
    } catch (err) {
      console.error('Error loading database.json, initializing fresh seed data:', err);
    }

    // Initialize fresh seed data
    const initial = generateInitialData();
    this.saveDataDirect(initial);
    return initial;
  }

  private saveDataDirect(data: DatabaseSchema) {
    try {
      const tempPath = `${DB_PATH}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
      fs.renameSync(tempPath, DB_PATH);

      // Also automatically save / update Excel workbook in the same folder
      this.saveExcelWorkbookDirect(data);
    } catch (err) {
      console.error('Error persisting database:', err);
    }
  }

  private saveExcelWorkbookDirect(data: DatabaseSchema) {
    try {
      // 1. Generate Excel Buffer
      const excelBuffer = this.generateExcelBuffer(data);

      // 2. Save locally next to database.json (e.g. data/database_expedicao.xlsx or custom DB_PATH.xlsx)
      const baseDir = path.dirname(DB_PATH);
      const localExcelPath = path.join(baseDir, 'EXPEDICAO_BASE_COMPLETA.xlsx');
      fs.writeFileSync(localExcelPath, excelBuffer);

      // 3. If a network folder is configured (e.g. F:\Base Server), also write direct Excel there!
      const networkTarget = this.getSavedNetworkPath();
      if (networkTarget) {
        const netDir = path.dirname(networkTarget);
        if (fs.existsSync(netDir)) {
          const netExcelPath = path.join(netDir, 'EXPEDICAO_BASE_COMPLETA.xlsx');
          fs.writeFileSync(netExcelPath, excelBuffer);
        }
      }
    } catch (err) {
      // Non-blocking for JSON operations
      console.warn('Excel auto-save notice:', err);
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

  private persist() {
    this.saveDataDirect(this.data);
  }

  // --- Supervisores ---
  public getSupervisores(): Supervisor[] {
    return this.data.supervisores;
  }

  public getSupervisorById(id: string): Supervisor | undefined {
    return this.data.supervisores.find(s => s.id === id);
  }

  public getSupervisorByEmail(email: string): Supervisor | undefined {
    return this.data.supervisores.find(s => s.email.toLowerCase() === email.toLowerCase());
  }

  public addSupervisor(supervisor: Supervisor): Supervisor {
    this.data.supervisores.push(supervisor);
    this.persist();
    return supervisor;
  }

  public updateSupervisor(id: string, updates: Partial<Supervisor>): Supervisor | null {
    const supIndex = this.data.supervisores.findIndex(s => s.id === id);
    if (supIndex === -1) return null;

    const existing = this.data.supervisores[supIndex];
    const updated: Supervisor = {
      ...existing,
      ...updates,
      id: existing.id // preserve ID
    };

    this.data.supervisores[supIndex] = updated;
    this.persist();
    return updated;
  }

  public deleteSupervisor(id: string): { success: boolean; error?: string } {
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

    this.data.supervisores.splice(supIndex, 1);
    this.persist();
    return { success: true };
  }

  // --- Separadores ---
  public getSeparadores(): Separador[] {
    return this.data.separadores;
  }

  public getSeparadorById(id: string): Separador | undefined {
    return this.data.separadores.find(s => s.id === id);
  }

  public addSeparador(nome: string): Separador {
    const now = new Date().toISOString();
    const newSep: Separador = {
      id: `sep_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      nome: nome.trim(),
      ativo: true,
      createdAt: now,
      updatedAt: now
    };
    this.data.separadores.push(newSep);
    this.persist();
    return newSep;
  }

  public updateSeparador(id: string, updates: Partial<{ nome: string; ativo: boolean }>): Separador | null {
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
    this.persist();
    return sep;
  }

  public bulkUpsertSeparadores(rows: { id?: string; nome: string; ativo?: boolean }[]): { inserted: number; updated: number; total: number } {
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();

    for (const row of rows) {
      if (!row.nome || !row.nome.trim()) continue;
      const cleanName = row.nome.trim();
      const cleanId = row.id ? String(row.id).trim() : '';
      const isActive = row.ativo !== undefined ? Boolean(row.ativo) : true;

      // First check if matching by ID
      let existing = cleanId ? this.data.separadores.find(s => s.id.toLowerCase() === cleanId.toLowerCase()) : undefined;

      // If not matched by ID, check if matching by exact name (case-insensitive)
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
        updated++;
      } else {
        const newId = cleanId && !this.data.separadores.some(s => s.id === cleanId) 
          ? cleanId 
          : `sep_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

        this.data.separadores.push({
          id: newId,
          nome: cleanName,
          ativo: isActive,
          createdAt: now,
          updatedAt: now
        });
        inserted++;
      }
    }

    this.persist();
    return { inserted, updated, total: this.data.separadores.length };
  }

  public deleteSeparador(id: string): boolean {
    const index = this.data.separadores.findIndex(s => s.id === id);
    if (index === -1) return false;
    this.data.separadores.splice(index, 1);
    this.persist();
    return true;
  }

  // --- Caixas Base ---
  public getCaixasBase(): CaixaBase[] {
    return this.data.caixas_base;
  }

  public findCaixaByCode(caixaCode: string): CaixaBase | undefined {
    const clean = caixaCode.trim().toUpperCase();
    return this.data.caixas_base.find(c => c.caixa.toUpperCase() === clean);
  }

  public upsertCaixa(caixaData: Omit<CaixaBase, 'id' | 'updatedAt'>): { caixa: CaixaBase; isNew: boolean } {
    const cleanCode = caixaData.caixa.trim().toUpperCase();
    const now = new Date().toISOString();
    const existingIndex = this.data.caixas_base.findIndex(c => c.caixa.toUpperCase() === cleanCode);

    if (existingIndex >= 0) {
      const existing = this.data.caixas_base[existingIndex];
      existing.pedido = caixaData.pedido.trim();
      existing.itens = Number(caixaData.itens) || 1;
      existing.data_captacao = caixaData.data_captacao;
      if (caixaData.cep_entrega !== undefined) existing.cep_entrega = caixaData.cep_entrega ? caixaData.cep_entrega.trim() : undefined;
      if (caixaData.rota !== undefined) existing.rota = caixaData.rota.trim();
      existing.updatedAt = now;
      this.persist();
      return { caixa: existing, isNew: false };
    } else {
      const newCaixa: CaixaBase = {
        id: `cx_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        caixa: cleanCode,
        pedido: caixaData.pedido.trim(),
        itens: Number(caixaData.itens) || 1,
        data_captacao: caixaData.data_captacao,
        cep_entrega: caixaData.cep_entrega ? caixaData.cep_entrega.trim() : undefined,
        rota: caixaData.rota ? caixaData.rota.trim() : undefined,
        updatedAt: now
      };
      this.data.caixas_base.push(newCaixa);
      this.persist();
      return { caixa: newCaixa, isNew: true };
    }
  }

  public bulkUpsertCaixas(rows: { caixa: string; pedido: string; itens: number; data_captacao?: string; cep_entrega?: string; rota?: string }[]): { inserted: number; updated: number; total: number } {
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();

    for (const row of rows) {
      if (!row.caixa || !row.pedido) continue;
      const cleanCode = String(row.caixa).trim().toUpperCase();
      const existing = this.data.caixas_base.find(c => c.caixa.toUpperCase() === cleanCode);
      const itemsCount = Math.max(1, parseInt(String(row.itens), 10) || 1);
      const capDate = row.data_captacao ? new Date(row.data_captacao).toISOString() : now;
      const cepStr = row.cep_entrega ? String(row.cep_entrega).trim() : '';
      const rotaStr = row.rota ? String(row.rota).trim() : '';

      if (existing) {
        existing.pedido = String(row.pedido).trim();
        existing.itens = itemsCount;
        existing.data_captacao = capDate;
        if (cepStr) existing.cep_entrega = cepStr;
        if (rotaStr) existing.rota = rotaStr;
        existing.updatedAt = now;
        updated++;
      } else {
        this.data.caixas_base.push({
          id: `cx_${Date.now()}_${Math.floor(Math.random() * 1000000)}`,
          caixa: cleanCode,
          pedido: String(row.pedido).trim(),
          itens: itemsCount,
          data_captacao: capDate,
          cep_entrega: cepStr || undefined,
          rota: rotaStr || undefined,
          updatedAt: now
        });
        inserted++;
      }
    }

    this.persist();
    return { inserted, updated, total: this.data.caixas_base.length };
  }

  public deleteCaixa(id: string): boolean {
    const index = this.data.caixas_base.findIndex(c => c.id === id);
    if (index === -1) return false;
    this.data.caixas_base.splice(index, 1);
    this.persist();
    return true;
  }

  public clearAllCaixas(): void {
    this.data.caixas_base = [];
    this.persist();
  }

  // --- Lancamentos ---
  public getLancamentos(): Lancamento[] {
    // Sort latest first
    return [...this.data.lancamentos].sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
  }

  public getLancamentosByCaixa(caixaCode: string): Lancamento[] {
    const clean = caixaCode.trim().toUpperCase();
    return this.data.lancamentos.filter(l => l.caixa.toUpperCase() === clean);
  }

  public addLancamento(entry: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    autor: string;
    autor_email: string;
    data?: string;
    observacoes?: string;
  }): { lancamento: Lancamento; isDuplicateWarning: boolean; previousLaunchCount: number } {
    const sep = this.getSeparadorById(entry.separador_id);
    const separador_nome = sep ? sep.nome : 'Separador Desconhecido';
    const cleanCaixa = entry.caixa.trim().toUpperCase();
    
    // Lookup box in caixas_base if items or pedido not provided
    let pedido = entry.pedido?.trim();
    let itens = Number(entry.itens);

    const baseBox = this.findCaixaByCode(cleanCaixa);
    if (baseBox) {
      if (!pedido) pedido = baseBox.pedido;
      if (isNaN(itens) || itens <= 0) itens = baseBox.itens;
    }

    if (!pedido) pedido = `PED-${cleanCaixa.replace(/\D/g, '') || '000'}`;
    if (isNaN(itens) || itens <= 0) itens = 1;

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

    return {
      lancamento: newLancamento,
      isDuplicateWarning,
      previousLaunchCount: previousLaunches.length
    };
  }

  public bulkAddLancamentos(entries: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    autor: string;
    autor_email: string;
    data?: string;
    observacoes?: string;
  }[]): { lancamentos: Lancamento[]; totalInserted: number; duplicatesCount: number } {
    const results: Lancamento[] = [];
    let duplicatesCount = 0;
    const now = new Date();

    for (const entry of entries) {
      if (!entry.caixa || !entry.separador_id) continue;
      const cleanCaixa = entry.caixa.trim().toUpperCase();
      const sep = this.getSeparadorById(entry.separador_id);
      const separador_nome = sep ? sep.nome : 'Separador';

      let pedido = entry.pedido?.trim();
      let itens = Number(entry.itens);

      const baseBox = this.findCaixaByCode(cleanCaixa);
      if (baseBox) {
        if (!pedido) pedido = baseBox.pedido;
        if (isNaN(itens) || itens <= 0) itens = baseBox.itens;
      }

      if (!pedido) pedido = `PED-${cleanCaixa.replace(/\D/g, '') || '000'}`;
      if (isNaN(itens) || itens <= 0) itens = 1;

      const previous = this.getLancamentosByCaixa(cleanCaixa);
      if (previous.length > 0) duplicatesCount++;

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
    return { lancamentos: results, totalInserted: results.length, duplicatesCount };
  }

  public updateLancamento(id: string, updates: Partial<{ separador_id: string; caixa: string; pedido: string; itens: number; observacoes: string }>): Lancamento | null {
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
    return item;
  }

  public deleteLancamento(id: string): boolean {
    const index = this.data.lancamentos.findIndex(l => l.id === id);
    if (index === -1) return false;
    this.data.lancamentos.splice(index, 1);
    this.persist();
    return true;
  }

  public bulkDeleteLancamentos(ids: string[]): { deletedCount: number; deletedIds: string[] } {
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
    }
    return { deletedCount: deletedIds.length, deletedIds };
  }

  public bulkUpdateLancamentos(ids: string[], updates: { separador_id?: string; observacoes?: string; itens?: number }): { updatedCount: number; updated: Lancamento[] } {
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
    }
    return { updatedCount: updated.length, updated };
  }

  public resetToSeeds(): DatabaseSchema {
    const initial = generateInitialData();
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

  public iniciarTempoOcioso(entry: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    observacao?: string;
    autor_nome?: string;
    autor_email?: string;
    hora_inicio?: string;
    data?: string;
  }): TempoOcioso {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const sep = this.getSeparadorById(entry.separador_id);
    const separador_nome = sep ? sep.nome : 'Separador';
    const brNow = getBrazilLocalTime();
    
    // Check if there's already an active in-progress pause for this separator and close it
    const activePause = this.data.tempos_ociosos.find(t => t.separador_id === entry.separador_id && t.status === 'em_andamento');
    if (activePause) {
      this.finalizarTempoOcioso(activePause.id, 'Fechado automaticamente ao iniciar nova pausa');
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
      autor_nome: entry.autor_nome || 'Supervisor',
      autor_email: entry.autor_email || 'supervisor@cdlog.com',
      createdAt: new Date().toISOString()
    };

    this.data.tempos_ociosos.push(newRecord);
    this.persist();
    return newRecord;
  }

  public finalizarTempoOcioso(id: string, observacao?: string, hora_fim?: string): TempoOcioso | null {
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
    return record;
  }

  public addTempoOciosoManual(entry: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    data: string;
    hora_inicio: string;
    hora_fim?: string;
    duracao_minutos?: number;
    observacao?: string;
    autor_nome?: string;
    autor_email?: string;
  }): TempoOcioso {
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
      autor_nome: entry.autor_nome || 'Supervisor',
      autor_email: entry.autor_email || 'supervisor@cdlog.com',
      createdAt: new Date().toISOString()
    };

    this.data.tempos_ociosos.push(newRecord);
    this.persist();
    return newRecord;
  }

  public updateTempoOcioso(id: string, updates: Partial<TempoOcioso>): TempoOcioso | null {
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
    return record;
  }

  public deleteTempoOcioso(id: string): boolean {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const index = this.data.tempos_ociosos.findIndex(t => t.id === id);
    if (index === -1) return false;
    this.data.tempos_ociosos.splice(index, 1);
    this.persist();
    return true;
  }

  public getStorageInfo() {
    const networkPath = this.getSavedNetworkPath();
    let localFileSize = 0;
    let localFileExists = false;
    let lastModified: string | null = null;

    try {
      if (fs.existsSync(DB_PATH)) {
        const stats = fs.statSync(DB_PATH);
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
      localDbPath: DB_PATH,
      localFileSize,
      localFileExists,
      lastModified,
      networkPath: networkPath,
      defaultNetworkShare: '\\\\serverapd\\publica\\Base Server\\database.json',
      networkDriveLetter: 'F:\\',
      networkAccessible,
      networkStatusMsg,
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
      tempos_ociosos: Array.isArray(imported.tempos_ociosos) ? imported.tempos_ociosos : (this.data.tempos_ociosos || [])
    };

    this.data = newData;
    this.persist();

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
}

export const db = new Database();
