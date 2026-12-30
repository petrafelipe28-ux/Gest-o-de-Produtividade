import {resourceBudget} from './resourceBudgetManager';
import {assertHybridOperationReady} from './hybridMode';
import {firestoreOnlyRequested} from './firestoreOnlyConfig';
import {readFreshBootstrap,type FreshBootstrapMarker} from './firestoreFreshBootstrap';
import {assertFreshBootstrapTarget} from './firestoreFreshBootstrapTarget';
import {readStableSupervisorRoster,assertSupervisorDocumentIdentity,assertSupervisorRosterUnchanged} from './firestoreSupervisorRoster.ts';
import {readStableOperationalBootstrap,assertOperationalBootstrapUnchanged} from './firestoreOperationalBootstrapRead.ts';
import {recoverBoxesSnapshot} from './launchSnapshotRecovery.ts';
import {reconcileBootstrapBoxes} from './firestoreBootstrapBoxes.ts';
import {createOperationalRepository,createFirestoreOperationalStorage,OPERATIONAL_COLLECTIONS} from './firestoreOperationalRepository';
import {createIntervalExclusionsRepository,createFirestoreIntervalExclusionStore} from './firestoreIntervalExclusions.ts';
import {auditAdministrativeReceiptCompatibility} from './firestoreAdministrativeReceiptPreflight';
import {createOperationalTransferService} from './firestoreOperationalTransfer';
import {firebasePrimaryTarget,currentMigrationCertificate} from './migrationAuthority';
import {resolvePickingMissing,pickingRemoteKey,selectPickingOutcome,parsePickingBaseCheck,PickingAutomaticLookupCooldown,type RemoteOutcome} from './pickingBaseRemote';
import type {Identification} from './pickingBaseReconciliation';
import { PickingBaseIndex, planPickingCompletion, pickingAllowedWithHistoryGap } from './pickingBaseReconciliation';
import {redisPrimaryEnabled,loadPrimaryCaixas,primaryMetadata,mergePrimaryCaixas,commitPrimaryCaixas,sameCaixa} from './redisPrimaryCaixas';
import { requirePositiveMaterials } from '../src/utils/materialQuantity';
import {isPickingProductionDateCorrection} from '../src/utils/declaredPicking0912';
import { parsePickingDate } from '../src/utils/parsePickingImport';
import { picking0712Rows, picking0712PreviousRows, picking0712AdditionalRows, picking0712Day, normalizePickingName } from '../src/utils/picking0712';
import {recordDbUsage} from './dbUsage';
import {planCaixasImport} from './caixasImportPlan';
import { collection, query, where, getDocsFromServer, doc, getDocFromServer, limit, startAfter } from './firestoreBudget';
import { CaixaLookupIndex } from './caixaLookupIndex';
import { LaunchIndex, BoxStatsIndex } from './launchIndex';
import {sharePointOutbox,makeEvent} from './sharepointOutbox';
import {planFreshLaunchDeletion} from './firestoreLaunchDeletion.ts';
import {commitFreshLaunchEdits} from './firestoreLaunchEdit.ts';
import { modoContingencia, readContingencia, loadContingencia, loadContingenciaIdentificada, commitContingencia, corrigirSeparadorContingencia, retirarItalloContingencia, retirarLucasProvisorios11, reconciliarDiario673, reconciliarDiarioPicking, recoverPickingCompletions, type Receipt, type Identity } from './lancamentosContingencia';
import { getRedisClient } from './redis';
import { CAIXAS_IMPORTACAO_PENDENTE_KEY, parseCaixasPendentes, combinarCaixasPendentes } from './caixasImportacaoPendente';
import { buildWorkbook } from './workbook';
import { writeWorkbookIsolated, generateWorkbookIsolated } from './workbookWorker';
import { confirmationIdentity, getLancamentoConfirmation, commitLancamentoConfirmation, espelharContingenciaFirebase } from './lancamentoConfirmation';
import { confirmarAlteracoesCaixasUpstash, marcarMutacaoLancamentos, publicarMutacaoLancamentos } from './redis';
import { randomUUID, createHash } from 'node:crypto';
import { resumirLotesConfirmados } from './lotePicklists';
import { CaixasFreshness } from './caixasFreshness';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import {
  confirmarExclusaoMetricasUpstash,
  carregarExclusoesIntervalos,
  salvarExclusoesIntervalos
} from './redis';
import {
  Supervisor, 
  Separador, 
  CaixaBase, 
  Lancamento, 
  TempoOcioso, 
  TipoTempoOcioso,
  TempoOperacao,
  MetricasProdutividadeOperador,
  ConfigTemposOperacao,
  DetalheIntervaloBipe,
  ResumoHistoricoBipesSeparador,
  RelatorioHistoricoBipesResponse,
  PeriodoHistoricoBipes,
  EstadoAtividadeOperador,
  RegistroReinicioProdutividade,
  RegistroExclusaoMetricasAntigas,
  PreviaExclusaoMetricasAntigasResponse,
  ExcluirMetricasAntigasResponse
} from '../src/types';
import {
  calcularTempoAtivoIntervalo,
  calcularStatusOperadorAoVivo,
  calcularIntervaloComPausas,
  parseHoraToMs,
  formatDurationStandard,
  getSaoPauloDayBoundaries,
  getSaoPauloDateStr,
  getSaoPauloWeekBoundaries
} from '../src/utils/dateUtils';
import { hashPassword, FELIPE_DEFAULT_PASSWORD, ADMIN_MASTER_KEY } from './authSecurity';
import { 
  syncFromFirestore,
  carregarEstadoMigradoFirestore,
  resetMigratedMetrics,
  getStartupCaixasRevision,
  isFirestoreQuotaContingency,
  salvarEstadoAtividadeFirestore,
  excluirLancamentosConfirmados, 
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
  carregarSnapshotCaixas,
  getCaixasRevision,
  getOperationalCaixasRevision,
  excluirTemposOperacaoFirestore,
  checkpointCaixasRestauradas,
  carregarNovasCaixasFirestore,
  markCaixaDeletedInFirestore,
  unmarkCaixaDeletedInFirestore
} from './firebase';
import { 
  saveDatabaseStateToUpstash,
  getDurableCaixasRevision,
  getDurableCaixasMetadata,
  loadDurableCaixasFromUpstash, 
  loadDatabaseStateFromUpstash,
  saveSeparadoresToUpstash,
  saveSupervisoresToUpstash,
  saveLancamentosToUpstash,
  saveTemposOciososToUpstash,
  setOperadorUltimoBip,
  getOperadorUltimoBip,
  clearOperadorUltimoBip,
  saveReiniciosToUpstash,
  loadReiniciosFromUpstash,
  saveTemposOperacaoToUpstash,
  saveConfigTemposOperacaoToUpstash,
  setOperadorEstadoAtividade,
  getOperadorEstadoAtividade,
  lookupRedisCaixa,
  removeRedisCaixa,
  updateRedisCaixa
} from './redis';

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
  tempos_operacao: TempoOperacao[];
  config_tempos_operacao: ConfigTemposOperacao;
  estados_atividade?: EstadoAtividadeOperador[];
  deleted_separadores?: string[];
  produtos: ProdutoEstoque[];
  reinicios_produtividade?: RegistroReinicioProdutividade[];
  exclusoes_metricas_antigas?: RegistroExclusaoMetricasAntigas[];
  corte_metricas_data?: string;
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

const felipeSecurity = FELIPE_DEFAULT_PASSWORD ? hashPassword(FELIPE_DEFAULT_PASSWORD) : null;

const INITIAL_SUPERVISORES: Supervisor[] = [
  {
    id: 'sup_admin_felipe',
    name: 'Felipe Petra',
    email: 'petrafelipe28@gmail.com',
    cargo: 'Líder Logístico',
    turno: 'Manhã',
    avatarColor: '#6B1D2F',
    role: 'administrador',
    ...(felipeSecurity ? { passwordHash: felipeSecurity.hash, passwordSalt: felipeSecurity.salt } : {}),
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
    tempos_operacao: [],
    config_tempos_operacao: { limiarPausaProlongadaMinutos: 60 },
    estados_atividade: [],
    deleted_separadores: ['flavia', 'flávia'],
    produtos: [],
    reinicios_produtividade: [],
    exclusoes_metricas_antigas: [],
    corte_metricas_data: ''
  };
}

// Helper to get formatted local time and date in America/Sao_Paulo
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


function getBrazilLocalTime(date: Date = new Date()) {
  return {
    time: timeFormatter.format(date),
    date: dateFormatter.format(date)
  };
}

/**
 * Calcula o desconto do intervalo de almoço das 13:00 às 14:00 no fuso de São Paulo (America/Sao_Paulo)
 * entre startMs e endMs. Garante não descontar duas vezes e não exceder o intervalo.
 */
export function calcularDescontoAlmocoMs(startMs: number, endMs: number): number {
  if (!startMs || !endMs || startMs >= endMs) return 0;

  let totalDescontoMs = 0;
  const cur = new Date(startMs);
  let iterations = 0;

  while (cur.getTime() <= endMs && iterations < 35) {
    iterations++;
    const spDt = getBrazilLocalTime(cur);

    // Janela de almoço das 13:00 às 14:00 em America/Sao_Paulo (UTC-3 fixo)
    const lunchStartMs = new Date(`${spDt.date}T13:00:00-03:00`).getTime();
    const lunchEndMs = new Date(`${spDt.date}T14:00:00-03:00`).getTime();

    const overlapStart = Math.max(startMs, lunchStartMs);
    const overlapEnd = Math.min(endMs, lunchEndMs);

    if (overlapEnd > overlapStart) {
      totalDescontoMs += (overlapEnd - overlapStart);
    }

    cur.setDate(cur.getDate() + 1);
    cur.setHours(0, 0, 0, 0);
  }

  return Math.min(totalDescontoMs, endMs - startMs);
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
  private launchIndex = new LaunchIndex<Lancamento>();
  private boxStatsIndex = new BoxStatsIndex<CaixaBase>();
  private isWriting = false;
  private writeQueue: (() => void)[] = [];
  private lastFirebaseSync: string = '';
  private isCloudReady: boolean = false;
  private intervalosExcluidos = new Set<string>();

  public async atualizarExclusoesIntervalos(): Promise<void> {
    if (firestoreOnlyRequested()) {
      const client=getFirestoreDb();
      if(!client)throw Error('FIRESTORE_EXCLUSIONS_UNAVAILABLE');
      const snapshot=await createIntervalExclusionsRepository(createFirestoreIntervalExclusionStore(client)).load();
      this.intervalosExcluidos=new Set(snapshot.rows.map(row=>JSON.stringify([row.operadorId,row.intervaloId])));
      return;
    }
    const registros = await carregarExclusoesIntervalos();

    this.intervalosExcluidos = new Set(
      registros.map(registro =>
        JSON.stringify([
          registro.operadorId,
          registro.intervaloId
        ])
      )
    );
    }
  constructor() {
    this.ensureDataDir();
    this.data = generateInitialData();
  }

  private missingLaunchMonths: Array<{month:string;expected:number}> = [];
  public getMissingLaunchMonths(){return this.missingLaunchMonths;}
  public hasIncompleteHistory(){return this.missingLaunchMonths.length>0;}
  private recoveryAccessReady = false;
  public hasRecoveryAccess(): boolean { return this.recoveryAccessReady; }
  public recoveryOperators() { return this.recoveryAccessReady ? this.data.separadores.filter(s=>s.ativo).map(s=>({id:s.id,nome:s.nome})) : []; }
  public recoveryBox(code:string) {
    if(!this.recoveryAccessReady)return null;
    const rows=this.data.caixas_base.filter(c=>String(c.caixa).trim().toUpperCase()===code);
    if(rows.length!==1)return null;
    const {caixa,pedido,itens}=rows[0];return {caixa,pedido,itens};
  }
  public async initialize(quotaCacheBoot = false): Promise<boolean> {
    assertHybridOperationReady();
    if(firestoreOnlyRequested())return this.initializeFreshFirestore();
    if(firebasePrimaryTarget())return this.initializeMigratedFirestore();
    this.recoveryAccessReady=false;
    this.missingLaunchMonths=[];
    this.lancamentosRecoveryBlocked = true;
    this.reiniciosRecoveryBlocked = true;
    this.lancamentosCacheRecoveryError=false;
    this.reiniciosCacheRecoveryError=false;
    this.launchIndex.invalidate();
    console.log('🔄 [Database] Inicializando banco com Upstash Redis Cloud e Google Firebase Firestore...');
    
    let caixasRecoveryRequired = false;
    let verifiedCaixasRevision: string | undefined;
    // 1. Carrega dados diretamente do cluster em nuvem do Upstash Redis
    try {
      const upstashState = await loadDatabaseStateFromUpstash(quotaCacheBoot, getStartupCaixasRevision());
      const partialAllowed=process.env.REDIS_PRIMARY_TEMPORARY==='true' && !!upstashState?.missingLaunchMonths?.length && Array.isArray(upstashState.lancamentos) && !upstashState.lancamentosRecoveryError;
      if (quotaCacheBoot && (!upstashState || upstashState.caixasRecoveryRequired ||
          upstashState.lancamentosDirtyToken || upstashState.lancamentosRecoveryError || upstashState.reiniciosRecoveryError ||
          !Array.isArray(upstashState.caixas_base) || upstashState.caixas_base.length < 10000 ||
          !Array.isArray(upstashState.lancamentos) || (!upstashState.lancamentos.length && !partialAllowed) ||
          !Array.isArray(upstashState.reinicios_produtividade) ||
          !Array.isArray(upstashState.supervisores) || !upstashState.supervisores.length ||
          !Array.isArray(upstashState.separadores) || !upstashState.separadores.length ||
          !upstashState.last_sync || !Number.isFinite(Date.parse(upstashState.last_sync)))) {
        const reasons:string[]=[];
        if(!upstashState)reasons.push('estado-ausente');
        else{
          if(upstashState.caixasRecoveryRequired||!Array.isArray(upstashState.caixas_base)||upstashState.caixas_base.length<10000)reasons.push('base-incompleta');
          if(upstashState.lancamentosDirtyToken)reasons.push('mutacao-pendente');
          if(upstashState.lancamentosRecoveryError)reasons.push('particao-lancamentos-incompleta');
          if(!Array.isArray(upstashState.lancamentos)||!upstashState.lancamentos.length)reasons.push('historico-ausente');
          if(upstashState.reiniciosRecoveryError||!Array.isArray(upstashState.reinicios_produtividade))reasons.push('zeragens-incompletas');
          if(!Array.isArray(upstashState.supervisores)||!upstashState.supervisores.length)reasons.push('supervisores-ausentes');
          if(!Array.isArray(upstashState.separadores)||!upstashState.separadores.length)reasons.push('separadores-ausentes');
          if(!upstashState.last_sync||!Number.isFinite(Date.parse(upstashState.last_sync)))reasons.push('sincronizacao-sem-marcador');
        }
        console.warn('[Recuperação] Cache operacional bloqueado:',JSON.stringify({reasons}));
        // Separate incident-only capability. Never clear the normal readiness
        // gate or publish an incomplete launch history. No synthetic accounts.
        if(upstashState && reasons.length && reasons.every(reason=>['particao-lancamentos-incompleta','historico-ausente'].includes(reason)) &&
           Array.isArray(upstashState.caixas_base) && Array.isArray(upstashState.supervisores) && Array.isArray(upstashState.separadores) &&
           upstashState.supervisores.every(s=>s&&typeof s.id==='string'&&typeof s.email==='string') &&
           upstashState.separadores.every(s=>s&&typeof s.id==='string'&&typeof s.nome==='string')) {
          this.data.supervisores=upstashState.supervisores;
          this.data.separadores=upstashState.separadores.filter(s=>!['flavia','flávia'].includes(s.id.toLowerCase())&&!/flavia|flávia/i.test(s.nome));
          this.data.caixas_base=upstashState.caixas_base;
          this.recoveryAccessReady=true;
          console.warn('[Recuperação] Portal isolado disponível; histórico e gravações oficiais continuam bloqueados.');
          return false;
        }
        throw new Error('Cache operacional incompleto; inicialização bloqueada.');
      }
      if (upstashState) {
        caixasRecoveryRequired = Boolean(upstashState.caixasRecoveryRequired);
        verifiedCaixasRevision = upstashState.caixasVerifiedRevision;
        if (caixasRecoveryRequired) {
          this.data.caixas_base = [];
          this.cloudCaixasTotal = 0;
          this.caixasBaseStatus = { ready: false };
          this.caixasCacheRevision++;
        }
        this.missingLaunchMonths=upstashState.missingLaunchMonths||[];
        this.lancamentosDirtyToken = upstashState.lancamentosDirtyToken;
        this.lancamentosCacheRecoveryError = Boolean(upstashState.lancamentosRecoveryError);
        this.reiniciosCacheRecoveryError = Boolean(upstashState.reiniciosRecoveryError);
        if (!caixasRecoveryRequired && Array.isArray(upstashState.caixas_base) && upstashState.caixas_base.length > 0) {
          this.data.caixas_base = upstashState.caixas_base;
          this.cloudCaixasTotal = upstashState.caixas_base.length;
        }
        if (Array.isArray(upstashState.supervisores) && upstashState.supervisores.length > 0) {
          this.data.supervisores = upstashState.supervisores;
        }
        if (Array.isArray(upstashState.separadores) && upstashState.separadores.length > 0) {
          const tombstones = this.data.deleted_separadores || ['flavia', 'flávia'];
          this.data.separadores = upstashState.separadores.filter(s => {
            if (!s || !s.nome) return false;
            const n = s.nome.trim().toLowerCase();
            const id = (s.id || '').trim().toLowerCase();
            return !tombstones.includes(n) && !tombstones.includes(id) && !/flavia|flávia/i.test(n);
          });
        }
        if (Array.isArray(upstashState.lancamentos)) {
          this.data.lancamentos = upstashState.lancamentos;
          this.lancamentosRecoveryBlocked = this.lancamentosCacheRecoveryError;
        }
        if (Array.isArray(upstashState.tempos_ociosos)) {
          this.data.tempos_ociosos = upstashState.tempos_ociosos;
        }
        if (Array.isArray(upstashState.tempos_operacao)) {
          this.data.tempos_operacao = upstashState.tempos_operacao;
        }
        if (upstashState.corte_metricas_data) {
          const spNow = getBrazilLocalTime().date;
          this.data.corte_metricas_data = upstashState.corte_metricas_data <= spNow ? upstashState.corte_metricas_data : '';
        }
        if (Array.isArray(upstashState.exclusoes_metricas_antigas)) this.data.exclusoes_metricas_antigas = upstashState.exclusoes_metricas_antigas;
        if (Array.isArray(upstashState.reinicios_produtividade)) {
          this.data.reinicios_produtividade = upstashState.reinicios_produtividade;
          this.reiniciosRecoveryBlocked = this.reiniciosCacheRecoveryError;
        }
        if (upstashState.config_tempos_operacao && typeof upstashState.config_tempos_operacao.limiarPausaProlongadaMinutos === 'number') {
          this.data.config_tempos_operacao = upstashState.config_tempos_operacao;
        }
        console.log(`⚡ [Upstash Redis] Base carregada da nuvem: ${this.data.caixas_base.length} caixas, ${this.data.separadores.length} separadores, ${this.data.supervisores.length} supervisores, ${this.data.tempos_operacao.length} tempos de operação, ${(this.data.reinicios_produtividade || []).length} reinícios.`);
      }
    } catch (upErr) {
      console.warn('Notice loading from Upstash Redis:', upErr);
      if (quotaCacheBoot) return false;
    }

    // Valida a versão do Upstash com um documento no Firebase.
    // Recupera a cópia compacta ou as alterações ausentes quando necessário.
    // Liberação operacional solicitada: não certifica a cópia nem consulta a coleção.
    if (verifiedCaixasRevision && !caixasRecoveryRequired) {
      this.caixasBaseStatus = {ready:true,validated:true,snapshotCount:this.data.caixas_base.length};
      this.caixasCloudRevision = verifiedCaixasRevision;
      this.caixasSnapshotProof={rows:this.data.caixas_base,revision:verifiedCaixasRevision,auditedAt:Date.now()};
      this.caixasFreshness.seedValidated(verifiedCaixasRevision);
    } else if (!caixasRecoveryRequired && process.env.CAIXAS_ALLOW_UNVERIFIED_CACHE !== 'false' && this.data.caixas_base.length > 0) {
      this.caixasBaseStatus = {
        ready: true,
        validated: false,
        mode: 'unverified-cache',
        warning: 'Base liberada a partir do cache, sem validação de completude ou atualização.',
        snapshotCount: this.data.caixas_base.length
      };
    }
    if (quotaCacheBoot) {
      if (caixasRecoveryRequired || !this.caixasBaseStatus.ready || this.lancamentosRecoveryBlocked || this.reiniciosRecoveryBlocked) return false;
      try {
      await this.refreshCaixasPendentes(true);
      if(redisPrimaryEnabled())await this.refreshPrimaryCaixas(true);
      await this.recuperarContingencia();
      const estados = await Promise.all(this.data.separadores.filter(s=>s.ativo).map(s=>getOperadorEstadoAtividade(s.id)));
      this.data.estados_atividade = estados.filter((estado): estado is NonNullable<typeof estado>=>!!estado);
      this.activityStatesLoaded = true;
      this.isCloudReady = false;
      this.caixasBaseStatus={...this.caixasBaseStatus,validated:false,mode:'unverified-cache',warning:'Cota Firebase esgotada; cópia operacional recuperada pelo Upstash.'};
      this.firebaseLookupBlockedUntil=Date.now()+30*60_000;
      console.warn('[Contingência] recuperação operacional pelo Upstash concluída; Firebase não validado.', JSON.stringify({missingMonths:this.missingLaunchMonths,availableLaunches:this.data.lancamentos.length}));
      return true;
      }catch(error){
        this.lancamentosRecoveryBlocked=true;this.reiniciosRecoveryBlocked=true;
        this.caixasBaseStatus={...this.caixasBaseStatus,ready:false,error:'Recuperação Redis incompleta; operação bloqueada.'};
        throw error;
      }
    }
    const synced = await this.initFirestoreSync(caixasRecoveryRequired || (!verifiedCaixasRevision && this.caixasBaseStatus.mode !== 'unverified-cache'));
    // A single successful revision read does not guarantee remaining daily quota.
    // Reuse the existing strict cache-only recovery, never publish partial cloud data.
    if(!synced && isFirestoreQuotaContingency()) {
      console.warn('[Contingência] Repetindo inicialização uma única vez com validação integral do cache.');
      return this.initialize(true);
    }
    if (this.caixasBaseStatus.ready) await this.refreshCaixasPendentes();

    // 3. Salva o estado oficial consolidado no Upstash Redis
    const ready = synced && (!caixasRecoveryRequired || this.caixasBaseStatus.validated === true) && !this.lancamentosRecoveryBlocked && !this.reiniciosRecoveryBlocked;
    if (ready) {
      await this.recuperarContingencia();
      await saveDatabaseStateToUpstash(this.data, Boolean(verifiedCaixasRevision));
      if (this.lancamentosDirtyToken) {
        if(!firebasePrimaryTarget())await publicarMutacaoLancamentos(this.data.lancamentos, this.lancamentosDirtyToken, this.data.tempos_operacao);
        this.lancamentosDirtyToken = undefined;
      }
    }
    return ready;
  }

  /** New installation: no historical certificate, Redis read, or synthetic accounts.
   * This prepares the in-memory model only. Server startup remains fenced until
   * all operational writers have been migrated and tested end-to-end. */
  private async initializeFreshFirestore():Promise<boolean>{
    assertFreshBootstrapTarget();
    const client=getFirestoreDb();
    if(!client)throw Error('Firestore indisponível para inicialização nova.');
    const supervisor=await readFreshBootstrap({
      marker:async()=>{
        const snapshot=await getDocFromServer(doc(client,'config','firestore_only_bootstrap_v1'));
        return snapshot.exists()?snapshot.data() as FreshBootstrapMarker:null;
      },
      supervisor:async id=>{
        const snapshot=await getDocFromServer(doc(client,'supervisores',id));
        return snapshot.exists()?snapshot.data() as any:null;
      }
    });
    // Fail closed on missing/changed accounts before publishing in-memory state.
    // Never substitute the bootstrap account for an existing supervisor roster.
    const supervisorReader={
      list:async()=>{
        const roster:ReturnType<typeof assertSupervisorDocumentIdentity>[]=[];
        const supervisors=collection(client,'supervisores');
        const pageSize=32;
        let cursor:import('firebase/firestore').QueryDocumentSnapshot|undefined;
        for(;;){
          const page=await getDocsFromServer(query(supervisors,...(cursor?[startAfter(cursor)]:[]),limit(pageSize)));
          for(const entry of page.docs)roster.push(assertSupervisorDocumentIdentity(entry.id,entry.data()));
          if(page.size<pageSize)return roster;
          cursor=page.docs[page.docs.length-1];
        }
      }
    };
    const supervisors=await readStableSupervisorRoster(supervisorReader,supervisor);
    const fresh=generateInitialData();
    // O estado novo não herda exclusões de instalações históricas.
    fresh.deleted_separadores=[];
    fresh.supervisores=supervisors as unknown as Supervisor[];
    // Read every operational collection from Firestore before publishing the RAM model.
    // A failed or corrupt read must abort startup rather than silently initialize an empty collection.
    // Receipts are recovered with the operational snapshots, never from legacy Redis.
    const operational=createOperationalRepository(createFirestoreOperationalStorage(client));
    const recovered=await readStableOperationalBootstrap(operational);
    const recoveredRevisions=new Map<string,number>();
    for(const {name,snapshot} of recovered){
      (fresh as unknown as Record<string,unknown>)[name]=snapshot.rows;
      recoveredRevisions.set(name,snapshot.revision);
    }
    // Optional emulator-only candidate recovery: never silently replace existing boxes.
    const candidateDigest=process.env.FIRESTORE_ONLY_BOX_CANDIDATE_DIGEST;
    if(candidateDigest){
      if(!/^[a-f0-9]{64}$/.test(candidateDigest))throw Error('FIRESTORE_BOX_CANDIDATE_INVALID_DIGEST');
      const manifestDoc=await getDocFromServer(doc(client,'_canonical_caixas_snapshots',candidateDigest));
      if(!manifestDoc.exists())throw Error('FIRESTORE_BOX_CANDIDATE_MISSING');
      const manifest=manifestDoc.data();
      if(manifest.digest!==candidateDigest)throw Error('FIRESTORE_BOX_CANDIDATE_DIGEST_MISMATCH');
      const boxes=await recoverBoxesSnapshot(manifest,async index=>{
        const part=await getDocFromServer(doc(client,'_canonical_caixas_snapshots',candidateDigest+'-p'+index));
        if(!part.exists())throw Error('FIRESTORE_BOX_CANDIDATE_PART_MISSING');
        return part.data();
      });
      // A candidate cannot become the only in-memory copy of operational boxes.
      // Require an independently persisted operational snapshot before startup.
      if(!fresh.caixas_base.length&&boxes.length)
        throw Error('FIRESTORE_BOX_CANDIDATE_NOT_COMMITTED_TO_OPERATIONAL');
      fresh.caixas_base=reconcileBootstrapBoxes(fresh.caixas_base,boxes) as CaixaBase[];
    }
    // Catch supervisor writes that occur while other operational collections
    // and the optional candidate are being recovered. Still not globally atomic.
    await assertSupervisorRosterUnchanged(supervisorReader,supervisor,supervisors);
    await assertOperationalBootstrapUnchanged(operational,recovered);
    // Publish revision tokens only after all required operational snapshots and the
    // optional canonical box candidate have passed their integrity checks.
    this.freshOperationalRevisions=recoveredRevisions;
    this.data=fresh;
    this.pendingCaixas=[];this.primaryCaixas=[];this.pendingRaw=null;
    this.pendingLancamentosCount=0;this.firebaseMirrorConfirmedCount=0;
    this.missingLaunchMonths=[];this.lancamentosDirtyToken=undefined;
    this.lancamentosCacheRecoveryError=false;this.reiniciosCacheRecoveryError=false;
    this.intervalosExcluidos.clear();this.launchIndex.invalidate();
    // The exclusion ledger is independent of historical Redis. Recover it before readiness.
    await this.atualizarExclusoesIntervalos();
    this.cloudCaixasTotal=this.data.caixas_base.length;this.caixasCacheRevision++;
    this.caixasBaseStatus={ready:true,validated:true,snapshotCount:this.data.caixas_base.length};
    this.lancamentosRecoveryBlocked=false;this.reiniciosRecoveryBlocked=false;
    this.activityStatesLoaded=true;this.isCloudReady=true;
    this.lastFirebaseSync=new Date().toISOString();
    console.info('[Firestore-only] Bootstrap administrativo validado; coleções operacionais recuperadas do Firestore.',JSON.stringify({collections:recovered.map(({name,snapshot})=>({name,revision:snapshot.revision,rows:snapshot.rows.length})),supervisores:supervisors.length,caixas:this.data.caixas_base.length}));
    return true;
  }

  private async initializeMigratedFirestore():Promise<boolean>{
    this.lancamentosRecoveryBlocked=true;this.reiniciosRecoveryBlocked=true;this.recoveryAccessReady=false;
    this.caixasBaseStatus={ready:false};currentMigrationCertificate();
    const recovered=await carregarEstadoMigradoFirestore();
    this.data={...recovered.data,deleted_separadores:[],corte_metricas_data:recovered.data.corte_metricas_data||'',exclusoes_metricas_antigas:recovered.data.exclusoes_metricas_antigas||[]} as DatabaseSchema;
    this.pendingCaixas=[];this.primaryCaixas=[];this.pendingRaw=recovered.pendingRaw;
    this.pendingLancamentosCount=0;this.firebaseMirrorConfirmedCount=0;this.missingLaunchMonths=[];
    this.lancamentosDirtyToken=undefined;this.lancamentosCacheRecoveryError=false;this.reiniciosCacheRecoveryError=false;
    this.intervalosExcluidos=new Set(recovered.exclusoes.map((r:any)=>JSON.stringify([r.operadorId,r.intervaloId])));
    this.cloudCaixasTotal=this.data.caixas_base.length;this.caixasCloudRevision=recovered.revision;
    this.caixasCacheRevision++;this.launchIndex.invalidate();this.caixasFreshness.seedValidated(recovered.revision);
    this.caixasSnapshotProof={rows:this.data.caixas_base,revision:recovered.revision,auditedAt:Date.now()};
    this.activityStatesLoaded=true;this.isCloudReady=true;this.lastFirebaseSync=new Date().toISOString();
    this.caixasBaseStatus={ready:true,validated:true,snapshotCount:this.data.caixas_base.length};
    this.lancamentosRecoveryBlocked=false;this.reiniciosRecoveryBlocked=false;
    console.info('[Migração] Fonte Firebase recuperada; cache Redis não foi usado como autoridade.',JSON.stringify({caixas:this.data.caixas_base.length,lancamentos:this.data.lancamentos.length,supervisores:this.data.supervisores.length,separadores:this.data.separadores.length}));
    return true;
  }

  private pendingLancamentosCount = 0;
  private firebaseMirrorConfirmedCount = 0;
  private firebaseMirrorQuotaBlocked = false;
  private mirrorBlockedUntil=0;
  private mirrorSnapshot?:{revision:string;loadedAt:number;receipts:Array<{id:string;receipt:Receipt;digest:string}>;ack:Record<string,string>};
  private contingenciaAtiva() { return !firebasePrimaryTarget()&&(process.env.REDIS_PRIMARY_TEMPORARY==='true' || modoContingencia() || this.pendingLancamentosCount > 0); }
  private async recuperarContingencia() {
    const receipts = await loadContingencia();
    this.pendingLancamentosCount = receipts.reduce((n, r) => n + r.rows.length, 0);
    const removedIds = new Set(receipts.flatMap(r => (r.removedRows || []).map(row => row.id)));
    if (removedIds.size) this.data.lancamentos = this.data.lancamentos.filter(row => !removedIds.has(row.id));
    for (const r of receipts) this.aplicarContingencia(r);
    if (receipts.length) console.info('[Contingência] diário recuperado:', this.pendingLancamentosCount);
  }
  private aplicarContingencia(r: Receipt) {
    for (const item of r.rows) {
      const same = this.data.lancamentos.find(l => l.id === item.id);
      const pickingHistory=(r.pickingCompletions||[]).flatMap(step=>step.originals).filter(old=>old.id===item.id);
      if(same&&pickingHistory.length){
        const sameCore=(a:Lancamento,b:Lancamento)=>a.id===b.id&&a.caixa===b.caixa&&a.pedido===b.pedido&&a.data===b.data&&a.separador_id===b.separador_id&&a.itens===b.itens&&!!a.pedidoPendente===!!b.pedidoPendente;
        if(sameCore(same,item))continue;
        if(!pickingHistory.some(old=>sameCore(same,old)))throw new Error('Complemento de picking incompatível com o histórico.');
        Object.assign(same,item);
        this.launchIndex.invalidate();
        this.data.lancamentos=this.data.lancamentos.slice();
        continue;
      }
      const original=r.provisionalCompletion?.originals.find(old=>old.id===item.id);
      if(same&&original&&same.pedidoPendente&&same.itens===0&&same.caixa===original.caixa&&same.separador_id===original.separador_id&&(same.pedido===original.pedido||same.pedido===item.pedido)){
        Object.assign(same,item);
        this.launchIndex.invalidate();
        this.data.lancamentos=this.data.lancamentos.slice();
      } else if (same && r.correctedIds?.includes(item.id)) {
        if (same.caixa !== item.caixa || same.pedido !== item.pedido) throw new Error('Correção de contingência incompatível com o histórico.');
        Object.assign(same, item);
        this.launchIndex.invalidate();
        this.data.lancamentos=this.data.lancamentos.slice();
      } else if (!same) {
        const conflict = this.findDuplicateLancamento(item.caixa, item.pedido);
        if (conflict) throw new Error('Conflito entre diário de contingência e histórico oficial; conciliação necessária.');
        this.data.lancamentos.push(item);
      }
    }
    if (!this.data.tempos_operacao) this.data.tempos_operacao = [];
    for (const t of r.tempos) if (!this.data.tempos_operacao.some(old => old.id === t.id)) this.data.tempos_operacao.unshift(t);
  }
  private async consultarConfirmacao(identity: Identity): Promise<any> {
    if (firestoreOnlyRequested()) {
      const db=getFirestoreDb();
      if(!db)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const repository=createOperationalRepository(createFirestoreOperationalStorage(db));
      const [receipts,launches]=await Promise.all([
        repository.load('confirmacoes_lancamentos'),repository.load('lancamentos')
      ]);
      if(!auditAdministrativeReceiptCompatibility(receipts.rows).compatible)
        throw Error('FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS');
      const prior=receipts.rows.find((row:any)=>row.id===identity.id) as any;
      if(!prior)return null;
      if(prior.fingerprint!==identity.fingerprint)throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFIRMATION_ID_REUSED'),{statusCode:409});
      // The receipt does not authorize resurrecting records deleted after confirmation.
      const saved=prior.response as any;
      const rows: Lancamento[]=saved.lancamentos||[saved.lancamento].filter(Boolean);
      if(rows.some(row=>!launches.rows.some((current:any)=>current.id===row.id)))
        throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFIRMATION_RECORD_REMOVED'),{statusCode:409});
      return {response:saved,tempos:[]};
    }
    const pending = await readContingencia(identity);
    if (pending) {
      return { ...pending, response: { ...pending.response, pendenteFirebase: true } };
    }
    if (this.contingenciaAtiva()) return null;
    return getLancamentoConfirmation(identity);
  }

  private lancamentosDirtyToken: string | undefined;
  private lancamentosRecoveryBlocked = false;
  private reiniciosRecoveryBlocked = false;
  private lancamentosCacheRecoveryError = false;
  private reiniciosCacheRecoveryError = false;
  private requireLancamentosReady(): void {
    if (this.lancamentosRecoveryBlocked || this.reiniciosRecoveryBlocked) {
      throw Object.assign(new Error('Histórico de lançamentos ou zeragens indisponível. Aguarde a recuperação antes de continuar.'), { status: 503, statusCode: 503 });
    }
  }

  private cloudCaixasTotal: number = 0;
  private caixasBaseStatus: { validated?: boolean; mode?: 'unverified-cache'; warning?: string; ready: boolean; error?: string; snapshotCount?: number; sourceCount?: number } = { ready: false };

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
    this.caixasCacheRevision++;
    return newBoxes.length;
  }

  public async initFirestoreSync(forceFull: boolean = false): Promise<boolean> {
    try {
      console.log('🔥 [Firestore Sincronização Autoritativa] Consultando cadastros oficiais na nuvem...');
      const hasLocalCaixas = this.data.caixas_base && this.data.caixas_base.length >= 10000;
      // Quando solicitado, valida a cópia permanente do Upstash sem varrer a coleção.
      const skipCaixas = this.caixasBaseStatus.mode === 'unverified-cache' || (hasLocalCaixas && !forceFull);
      const cloudData = await syncFromFirestore({ skipCaixasBaseIfHasLocal: skipCaixas, recoverAllLancamentos: true, skipLancamentos: this.lancamentosCacheRecoveryError || !this.lancamentosRecoveryBlocked, skipReinicios: this.reiniciosCacheRecoveryError || !this.reiniciosRecoveryBlocked });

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
          const tombstones = this.data.deleted_separadores || ['flavia', 'flávia'];
          const sepMap = new Map<string, Separador>();
          for (const sep of this.data.separadores) {
            if (sep && sep.id) {
              const n = (sep.nome || '').trim().toLowerCase();
              const id = (sep.id || '').trim().toLowerCase();
              if (!tombstones.includes(n) && !tombstones.includes(id) && !/flavia|flávia/i.test(n)) {
                sepMap.set(sep.id, sep);
              }
            }
          }
          for (const sep of cloudData.separadores) {
            if (sep && sep.id) {
              const n = (sep.nome || '').trim().toLowerCase();
              const id = (sep.id || '').trim().toLowerCase();
              if (!tombstones.includes(n) && !tombstones.includes(id) && !/flavia|flávia/i.test(n)) {
                sepMap.set(sep.id, sep);
              }
            }
          }
          this.data.separadores = Array.from(sepMap.values());
          await saveSeparadoresToUpstash(this.data.separadores);
        }

        const estados = new Map((this.data.estados_atividade || []).map(estado => [estado.operadorId, estado]));
        for (const estado of Array.isArray(cloudData.estados_atividade) ? cloudData.estados_atividade : []) {
          if (estado?.operadorId) estados.set(estado.operadorId, estado);
        }
        // Existing states stored before this release are still available through their original Redis keys.
        if (!this.activityStatesLoaded) {
          await Promise.all(this.data.separadores.filter(s => s.ativo && !estados.has(s.id)).map(async s => {
            const legacy = await getOperadorEstadoAtividade(s.id);
            if (legacy) estados.set(s.id, legacy);
          }));
          this.activityStatesLoaded = true;
        }
        this.data.estados_atividade = Array.from(estados.values());

        if (cloudData.corte_metricas_data) {
          const spNow = getBrazilLocalTime().date;
          if (cloudData.corte_metricas_data <= spNow && cloudData.corte_metricas_data > (this.data.corte_metricas_data || '')) {
            this.data.corte_metricas_data = cloudData.corte_metricas_data;
          }
        }
        if (cloudData.caixas_base_status) this.caixasBaseStatus = cloudData.caixas_base_status;
        // 3. Substitui a base pelo resultado confirmado da coleção permanente.
        if (!skipCaixas && Array.isArray(cloudData.caixas_base)) {
          this.caixasBaseStatus = { ready: true, validated: true };
          this.data.caixas_base = cloudData.caixas_base;
          this.cloudCaixasTotal = this.data.caixas_base.length;
          this.caixasCacheRevision++;
        }

        // Only a complete recovery can unblock publication, including an empty collection.
        if (Array.isArray(cloudData.lancamentos) && !this.lancamentosCacheRecoveryError) {
          this.data.lancamentos = cloudData.lancamentos;
          this.lancamentosRecoveryBlocked = false;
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

        // 6. Tempos de Operação (Intervalo entre lotes):
        if (Array.isArray(cloudData.tempos_operacao) && cloudData.tempos_operacao.length > 0) {
          const topMap = new Map<string, TempoOperacao>();
          for (const t of this.data.tempos_operacao) {
            if (t && t.id) topMap.set(t.id, t);
          }
          for (const t of cloudData.tempos_operacao) {
            if (t && t.id) topMap.set(t.id, t);
          }
          this.data.tempos_operacao = Array.from(topMap.values());
        }

        if (Array.isArray(cloudData.reinicios_produtividade) && !this.reiniciosCacheRecoveryError) {
          this.data.reinicios_produtividade = cloudData.reinicios_produtividade;
          this.reiniciosRecoveryBlocked = false;
        }

        this.isCloudReady = true;
        this.lastFirebaseSync = new Date().toISOString();
        if (!this.lancamentosRecoveryBlocked && !this.reiniciosRecoveryBlocked) this.persist();
        console.log(`🔥 [Firestore Sincronização Concluída] Total: ${this.data.supervisores.length} supervisores, ${this.data.separadores.length} separadores, ${this.data.caixas_base.length} caixas base.`);
        return !cloudData.caixas_base_status;
      }
      return false;
    } catch (err) {
      console.warn('Notice syncing from Firestore:', err);
      return false;
    }
  }

  public async forceReloadFromFirestore(): Promise<boolean> {
    if(process.env.REDIS_PRIMARY_TEMPORARY==='true')throw Error('Sincronização manual suspensa no modo Redis principal.');
    // Explicit retry permits one new recovery attempt, without a background retry loop.
    this.lancamentosCacheRecoveryError = false;
    this.reiniciosCacheRecoveryError = false;
    this.lancamentosRecoveryBlocked = true;
    this.reiniciosRecoveryBlocked = true;
    const synced = await this.initFirestoreSync(true);
    const ready = synced && !this.lancamentosRecoveryBlocked && !this.reiniciosRecoveryBlocked;
    if (ready) {
      await this.recuperarContingencia();
      await saveDatabaseStateToUpstash(this.data);
      if (this.lancamentosDirtyToken) {
        if(!firebasePrimaryTarget())await publicarMutacaoLancamentos(this.data.lancamentos, this.lancamentosDirtyToken, this.data.tempos_operacao);
        this.lancamentosDirtyToken = undefined;
      }
    }
    return ready;
  }

  private caixasReloadPromise: Promise<{ revision: string; validated: boolean }> | null = null;
  private caixasCloudRevision: string | null = null;
  private caixasSnapshotProof: {rows:CaixaBase[];revision:string;auditedAt:number}|null=null;
  private readonly caixasFreshness = new CaixasFreshness({
    probe: () => firebasePrimaryTarget()?getOperationalCaixasRevision():getDurableCaixasRevision(),
    reload: validate => this.reloadCaixasSnapshot(validate)
  });

  private pendingCaixas: CaixaBase[] = [];
  private primaryCaixas:CaixaBase[]=[];
  private primaryCaixasRevision='';
  private primaryBaseRevision='';
  private primaryCheckedUntil=0;
  private primaryRead:Promise<void>|null=null;
  private async refreshPrimaryCaixas(force=false):Promise<void>{
    if(!redisPrimaryEnabled())return;
    if(this.primaryRead)return this.primaryRead;
    if(!force&&Date.now()<this.primaryCheckedUntil)return;
    this.primaryRead=(async()=>{
      const redis=getRedisClient();
      if(!redis)throw Object.assign(Error('Base Redis indisponível; operação não confirmada.'),{statusCode:503});
      const metadata=await getDurableCaixasMetadata();
      if(!metadata||metadata.count!==this.data.caixas_base.length)throw Object.assign(Error('Snapshot Redis incompleto ou alterado; recuperação necessária.'),{statusCode:503});
      if(this.primaryBaseRevision&&this.primaryBaseRevision!==metadata.revision)throw Object.assign(Error('Revisão de origem mudou; conciliação Redis necessária.'),{statusCode:503});
      const current=await primaryMetadata(redis);
      if(current.sourceRevision&&current.sourceRevision!==metadata.revision)throw Object.assign(Error('Complemento Redis pertence a outra revisão; dados preservados.'),{statusCode:503});
      if(current.revision!==this.primaryCaixasRevision){
        const snapshot=await loadPrimaryCaixas(redis);
        mergePrimaryCaixas(combinarCaixasPendentes(this.data.caixas_base,this.pendingCaixas),snapshot.items);
        this.primaryCaixas=snapshot.items;this.primaryCaixasRevision=snapshot.revision;this.caixasCacheRevision++;
      }
      this.primaryBaseRevision=metadata.revision;
      this.primaryCheckedUntil=Date.now()+15_000;
      resourceBudget.setPending(this.getCaixasBase().length-this.data.caixas_base.length);
    })();
    try{await this.primaryRead;}finally{this.primaryRead=null;}
  }
  private pendingRaw: string | null = null;
  private pendingCheckedUntil = 0;
  private pendingRead: Promise<void> | null = null;
  private combinedCaixas: CaixaBase[] = [];
  private combinedOfficial: CaixaBase[] | null = null;
  private combinedPending: CaixaBase[] | null = null;
  private combinedRevision = -1;

  private async refreshCaixasPendentes(strict=false): Promise<void> {
    if(firebasePrimaryTarget())return; // The reconciled supplement is part of the canonical snapshot.
    if (this.pendingRead) { await this.pendingRead; if(!strict)return; }
    if (!strict&&Date.now() < this.pendingCheckedUntil) return;
    this.pendingRead = (async () => {
      try {
        const redis = getRedisClient();
        if (!redis) {if(strict)throw Error('Redis indisponível.');return;}
        const raw = await redis.get(CAIXAS_IMPORTACAO_PENDENTE_KEY);
        if(raw===null&&(this.pendingRaw!==null||(strict&&redisPrimaryEnabled())))throw Error('Complemento operacional desapareceu; cópia anterior preservada.');
        if (raw !== this.pendingRaw) {
          const items = parseCaixasPendentes(raw);
          this.pendingCaixas = items;
          this.pendingRaw = raw;
          this.caixasCacheRevision++;
        }
      } catch(error) {
        // Do not replace official data or accept a partially parsed import.
        console.warn('[Caixas pendentes] Leitura inválida ou indisponível; mantendo última cópia operacional válida.');
        if(strict)throw error;
      } finally {
        this.pendingCheckedUntil = Date.now() + 60_000;
      }
    })();
    try { await this.pendingRead; }
    finally { this.pendingRead = null; }
  }

  public async ensureCaixasAtualizadas(force = false): Promise<void> {
    if (firestoreOnlyRequested()) {
      if (!this.caixasBaseStatus.ready || !this.caixasBaseStatus.validated) throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
      return; // The fresh operational snapshot is authoritative; never read legacy caixa documents.
    }
    if(redisPrimaryEnabled()){
      if(!this.caixasBaseStatus.ready)throw Object.assign(Error('Base Redis em recuperação.'),{statusCode:503});
      await this.refreshCaixasPendentes(force);
      await this.refreshPrimaryCaixas(force);
      return;
    }
    // Keep the already recovered snapshot operational when a verification fails
    // solely because the quota ran out. Never certify an incomplete snapshot.
    if (this.caixasBaseStatus.mode !== 'unverified-cache') {
      try { await this.caixasFreshness.ensure(force); }
      catch (error) {
        if (!modoContingencia() || !this.caixasBaseStatus.ready || !this.data.caixas_base.length ||
            (error as {code?:string})?.code !== 'resource-exhausted') throw error;
        this.caixasBaseStatus={ready:true,validated:false,mode:'unverified-cache',warning:'Cota de leitura esgotada; última cópia recuperada mantida.',snapshotCount:this.data.caixas_base.length};
        this.firebaseLookupBlockedUntil=Date.now()+30*60_000;
        this.isCloudReady=false;
        console.warn('[Contingência] Base operacional preservada após esgotamento de cota.');
      }
    }
    if (this.caixasBaseStatus.ready) await this.refreshCaixasPendentes();
  }

  private pickingBaseRecovery?:Promise<void>;
  private pickingBaseRecoveryAfter=0;
  /** Only the picking workflow attempts recovery from contingency. No full collection scan. */
  private async recoverPickingBaseVerification():Promise<void>{
    if(isFirestoreQuotaContingency()||this.caixasBaseStatus.validated===true)return;
    if(this.pickingBaseRecovery)return this.pickingBaseRecovery;
    if(Date.now()<this.pickingBaseRecoveryAfter||Date.now()<this.firebaseLookupBlockedUntil)return;
    this.pickingBaseRecoveryAfter=Date.now()+15*60_000;
    this.pickingBaseRecovery=(async()=>{
      try{
        const result=await this.reloadCaixasSnapshot(true);
        if(result.validated){this.caixasFreshness.seedValidated(result.revision);console.info('[Picking] Verificação da Base Geral recuperada.');}
      }catch(error){
        const quota=String((error as {code?:string})?.code||'').includes('resource-exhausted');
        if(quota)this.firebaseLookupBlockedUntil=Date.now()+30*60_000;
        this.pickingBaseRecoveryAfter=Date.now()+(quota?6*60*60_000:15*60_000);
        console.warn('[Picking] Verificação da base ainda indisponível; cópia preservada.');
      }
    })();
    try{await this.pickingBaseRecovery;}finally{this.pickingBaseRecovery=undefined;}
  }

  public async recarregarCaixasBase(): Promise<void> {
    if (this.caixasBaseStatus.mode === 'unverified-cache') return;
    await this.reloadCaixasSnapshot(true);
  }

  private async reloadCaixasSnapshot(validate: boolean): Promise<{ revision: string; validated: boolean }> {
    if (this.caixasReloadPromise) return this.caixasReloadPromise;
    this.caixasReloadPromise = (async () => {
      if(firebasePrimaryTarget()){
        const snapshot=await carregarSnapshotCaixas();
        if(snapshot.revision!==this.caixasCloudRevision){this.data.caixas_base=snapshot.items;this.cloudCaixasTotal=snapshot.items.length;this.caixasCacheRevision++;}
        this.caixasCloudRevision=snapshot.revision;this.caixasBaseStatus={ready:true,validated:true,snapshotCount:snapshot.items.length};
        this.caixasSnapshotProof={rows:this.data.caixas_base,revision:snapshot.revision,auditedAt:Date.now()};return {revision:snapshot.revision,validated:true};
      }
      const proof=this.caixasSnapshotProof;
      // Verify against the authoritative revision and atomic Redis count. A full
      // scan is still mandatory on changes, uncertain state or hourly integrity audit.
      if(validate && proof && proof.rows===this.data.caixas_base && proof.revision===this.caixasCloudRevision &&
        Date.now()-proof.auditedAt<60*60_000 && this.caixasBaseStatus.ready){
        const metadata=await getDurableCaixasMetadata();
        if(metadata?.revision===proof.revision&&metadata.count===proof.rows.length){
          const revision=await getCaixasRevision();
          if(proof.rows===this.data.caixas_base&&revision===proof.revision){
            this.caixasBaseStatus={ready:true,validated:true,snapshotCount:proof.rows.length};
            recordDbUsage('Upstash / validação por revisão',{skipped:1});
            return {revision,validated:true};
          }
        }
      }
      const originalRows=this.data.caixas_base;
      const originalByCode = new Map(this.data.caixas_base.map(c => [c.caixa.trim().toUpperCase(), c]));
      const originalIds = new Set(this.data.caixas_base.map(c => c.id));
      let snapshot = validate ? null : await loadDurableCaixasFromUpstash();
      const validated = !snapshot || snapshot.complete === false;
      if (validated) snapshot = await carregarSnapshotCaixas();
      if (!snapshot || snapshot.complete === false) throw new Error('Cópia de caixas indisponível.');
      if (snapshot.revision === this.caixasCloudRevision) {
        if(validated&&this.data.caixas_base.length!==snapshot.items.length){
          const byId=new Map(snapshot.items.map(row=>[row.id,row]));
          const safeSuperset=this.data.caixas_base===originalRows&&this.data.caixas_base.every(row=>{
            const candidate=byId.get(row.id);
            return candidate&&candidate.caixa===row.caixa&&candidate.pedido===row.pedido&&Number(candidate.itens)===Number(row.itens)&&candidate.updatedAt===row.updatedAt;
          });
          if(safeSuperset){
            this.data.caixas_base=snapshot.items;
            this.cloudCaixasTotal=snapshot.items.length;this.caixasCacheRevision++;
            this.caixasSnapshotProof={rows:this.data.caixas_base,revision:snapshot.revision,auditedAt:Date.now()};
            console.info('[Caixas] Snapshot da mesma revisão complementou a cópia local.');
          }else{
            this.caixasSnapshotProof=null;
            this.caixasBaseStatus={...this.caixasBaseStatus,validated:false,warning:'Contagem da cópia local diverge do snapshot; dados preservados para auditoria.'};
            console.warn('[Caixas] Contagens divergentes na mesma revisão:',JSON.stringify({local:this.data.caixas_base.length,snapshot:snapshot.items.length}));
            return {revision:snapshot.revision,validated:false};
          }
        }
        if(validated)this.caixasBaseStatus={ready:true,validated:true,snapshotCount:this.data.caixas_base.length};
        // Only refresh proof for the exact snapshot already known, not for a locally changed array.
        if(proof?.rows===this.data.caixas_base&&proof.revision===snapshot.revision&&snapshot.items.length===proof.rows.length)
          this.caixasSnapshotProof={...proof,auditedAt:Date.now()};
        return { revision: snapshot.revision, validated };
      }
      // Preserva gravações e exclusões locais que terminaram durante a leitura.
      const currentIds = new Set(this.data.caixas_base.map(c => c.id));
      const deletedIds = new Set([...originalIds].filter(id => !currentIds.has(id)));
      const merged = new Map<string, CaixaBase>();
      for (const caixa of snapshot.items) {
        if (!deletedIds.has(caixa.id)) merged.set(caixa.caixa.trim().toUpperCase(), caixa);
      }
      for (const caixa of this.data.caixas_base) {
        if (originalByCode.get(caixa.caixa.trim().toUpperCase()) !== caixa) {
          merged.set(caixa.caixa.trim().toUpperCase(), caixa);
        }
      }
      const unchangedDuringRead=this.data.caixas_base===originalRows;
      this.data.caixas_base = Array.from(merged.values());
      this.caixasSnapshotProof=unchangedDuringRead&&this.data.caixas_base.length===snapshot.items.length
        ?{rows:this.data.caixas_base,revision:snapshot.revision,auditedAt:Date.now()}:null;
      this.cloudCaixasTotal = this.data.caixas_base.length;
      this.caixasBaseStatus = validated ? {ready:true,validated:true} : {ready:true,validated:false,warning:'Cópia atualizada no Upstash; revisão Firebase ainda não verificada.'};
      this.caixasCloudRevision = snapshot.revision;
      this.caixasCacheRevision++;
      return { revision: snapshot.revision, validated };
    })();
    try { return await this.caixasReloadPromise; }
    finally { this.caixasReloadPromise = null; }
  }

  public hasRecoveredOperationalData(): boolean {
    return this.caixasBaseStatus.ready && !this.lancamentosRecoveryBlocked && !this.reiniciosRecoveryBlocked;
  }

  public getFirebaseStatus() {
    const config = getFirebaseConfigDetails();
    return {
      connected: !redisPrimaryEnabled()&&this.isCloudReady && !this.firebaseMirrorQuotaBlocked,
      primary:redisPrimaryEnabled()?'Redis':'Firestore',
      firestoreSuspended:redisPrimaryEnabled(),
      projectId: config?.projectId || 'giga-wharf-3xfhk',
      firestoreDatabaseId: config?.firestoreDatabaseId || 'ai-studio-gestodeprodutivi-f82e1769-4593-4d66-9c93-c678cbafc099',
      lastSync: this.lastFirebaseSync,
      caixasBase: { ...this.caixasBaseStatus, importacaoPendente: { totalLote: this.pendingCaixas.length, novasOperacionais: Math.max(0, this.getCaixasBase().length - this.data.caixas_base.length) } },
      lancamentosCache: { ready: !this.lancamentosRecoveryBlocked, historyComplete:!this.hasIncompleteHistory(), missingMonths:this.getMissingLaunchMonths(), contingencia: this.contingenciaAtiva(), pendentesFirebase: Math.max(0,this.pendingLancamentosCount-this.firebaseMirrorConfirmedCount) },
      reiniciosCache: { ready: !this.reiniciosRecoveryBlocked },
      counts: {
        lancamentos: this.data.lancamentos.length,
        separadores: this.data.separadores.length,
        caixas_base: Math.max(this.getCaixasBase().length, this.cloudCaixasTotal),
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

  private excelDebounceTimer: NodeJS.Timeout | null = null;
  private excelWriting = false;
  private excelDirty = false;

  public scheduleExcelWorkbookUpdate() {
    // The cloud database is durable. Avoid cloning the complete database on every write in Render.
    // Manual exports are still available; local deployments keep automatic XLSX by default.
    if (process.env.RENDER === 'true' && process.env.AUTO_EXCEL_WORKBOOK !== 'true') return;
    this.excelDirty = true;
    if (this.excelDebounceTimer || this.excelWriting) return;
    this.excelDebounceTimer = setTimeout(() => {
      this.excelDebounceTimer = null;
      if (this.lancamentosRecoveryBlocked || this.reiniciosRecoveryBlocked) return;
      this.excelDirty = false;
      this.excelWriting = true;
      const networkTarget = this.getSavedNetworkPath();
      const targets = [LOCAL_EXCEL_PATH];
      if (this.canWriteNetworkTarget(networkTarget)) targets.push(path.join(path.dirname(networkTarget), 'EXPEDICAO_BASE_COMPLETA.xlsx'));
      const { lancamentos, separadores, supervisores, tempos_ociosos } = this.data;
      const caixas_base=this.getCaixasBase();
      void writeWorkbookIsolated({ lancamentos, separadores, supervisores, caixas_base, tempos_ociosos }, targets)
        .catch(error => console.warn('Exportação automática Excel pendente:', error.message))
        .finally(() => {
          this.excelWriting = false;
          if (this.excelDirty) this.scheduleExcelWorkbookUpdate();
        });
    }, 10000);
    this.excelDebounceTimer.unref?.();
  }

  private persist() {
    // Firestore-only must not use a local Excel export as an implicit durability layer.
    if (firestoreOnlyRequested()) return;
    if (this.hasIncompleteHistory() || this.lancamentosRecoveryBlocked || this.reiniciosRecoveryBlocked) return;
    this.scheduleExcelWorkbookUpdate();
  }

  private manualExcelPromise: Promise<Buffer> | null = null;

  public generateExcelDownload(): Promise<Buffer> {
    this.requireLancamentosReady();
    if (this.reiniciosRecoveryBlocked || !this.caixasBaseStatus.ready || this.hasIncompleteHistory()) {
      throw new Error('Dados ainda não estão completos para exportação integral.');
    }
    // Concurrent downloads share one snapshot and one worker; no completed result is cached.
    if (this.manualExcelPromise) return this.manualExcelPromise;
    const { lancamentos, separadores, supervisores, tempos_ociosos } = this.data;
      const caixas_base=this.getCaixasBase();
    this.manualExcelPromise = generateWorkbookIsolated({ lancamentos, separadores, supervisores, caixas_base, tempos_ociosos })
      .finally(() => { this.manualExcelPromise = null; });
    return this.manualExcelPromise;
  }

  public generateExcelBuffer(customData?: DatabaseSchema): Buffer {
    return buildWorkbook(customData || {...this.data,caixas_base:this.getCaixasBase()}, XLSX);
  }

  // --- Supervisores ---
  public getSupervisores(): Supervisor[] {
    if(firebasePrimaryTarget() || firestoreOnlyRequested()){if(!this.data.supervisores.length)throw Error('Contas canônicas indisponíveis. Nenhuma conta padrão foi criada.');return this.data.supervisores;}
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
    const updated = { ...this.data.supervisores[supIndex], passwordHash: hash, passwordSalt: salt };
    await saveDocumentToFirestore('supervisores', updated.id, updated);
    this.data.supervisores[supIndex] = updated;
    this.persist();
    return updated;
  }

  public async addSupervisor(supervisor: Supervisor): Promise<Supervisor> {
    const existingIndex = this.data.supervisores.findIndex(
      s => s.id === supervisor.id || s.email.toLowerCase() === supervisor.email.toLowerCase()
    );
    if (existingIndex >= 0) {
      const updated = { ...this.data.supervisores[existingIndex], ...supervisor };
      await saveDocumentToFirestore('supervisores', updated.id, updated);
      this.data.supervisores[existingIndex] = updated;
      this.persist();
      return updated;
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
    if (firestoreOnlyRequested()) throw Object.assign(Error('FIRESTORE_ONLY_DEFAULT_ADMIN_FORBIDDEN'), {code:'FIRESTORE_ONLY_DEFAULT_ADMIN_FORBIDDEN'});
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

  // Revisions are captured at recovery; a competing process causes a hard conflict,
  // never a silent overwrite of its changes.
  private freshOperationalRevisions=new Map<string,number>();
  private async commitFreshSeparadores(rows:Separador[]):Promise<void>{
    const expected=this.freshOperationalRevisions.get('separadores');
    if(expected===undefined)throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
    const client=getFirestoreDb();
    if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const next=await createOperationalRepository(createFirestoreOperationalStorage(client)).replace('separadores',expected,rows);
    this.freshOperationalRevisions.set('separadores',next.revision);
  }
  // Time-off mutations are serialized locally and committed with the same
  // revision-checked operational snapshot used during fresh recovery.
  private temposOciososWriteTail:Promise<void>=Promise.resolve();
  private runTemposOciososWrite<T>(operation:()=>Promise<T>):Promise<T>{
    if(!firestoreOnlyRequested())return operation();
    const result=this.temposOciososWriteTail.then(operation);
    this.temposOciososWriteTail=result.then(()=>{},()=>{});
    return result;
  }
  private async commitFreshTemposOciosos(rows:TempoOcioso[]):Promise<void>{
    const expected=this.freshOperationalRevisions.get('tempos_ociosos');
    if(expected===undefined)throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
    const client=getFirestoreDb();
    if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const clean=JSON.parse(JSON.stringify(rows)) as TempoOcioso[];
    const next=await createOperationalRepository(createFirestoreOperationalStorage(client)).replace('tempos_ociosos',expected,clean);
    this.freshOperationalRevisions.set('tempos_ociosos',next.revision);
  }
  private separadoresWriteTail:Promise<void>=Promise.resolve();
  private runSeparadoresWrite<T>(operation:()=>Promise<T>):Promise<T>{
    const result=this.separadoresWriteTail.then(operation);
    this.separadoresWriteTail=result.then(()=>{},()=>{});return result;
  }
  public addSeparador(nome:string){return this.runSeparadoresWrite(()=>this.performAddSeparador(nome));}
  public updateSeparador(id:string,updates:Partial<{nome:string;ativo:boolean}>){return this.runSeparadoresWrite(()=>this.performUpdateSeparador(id,updates));}
  public bulkUpsertSeparadores(rows:{id?:string;nome:string;ativo?:boolean}[]){return this.runSeparadoresWrite(()=>this.performBulkUpsertSeparadores(rows));}
  public deleteSeparador(id:string){return this.runSeparadoresWrite(()=>this.performDeleteSeparador(id));}

  private async performAddSeparador(nome: string): Promise<Separador> {
    const cleanNome=nome.trim();
    if(!cleanNome)throw Object.assign(Error('Informe o nome do separador.'),{statusCode:400});
    const existing=this.data.separadores.find(s=>s.nome.toLowerCase()===cleanNome.toLowerCase());
    if(existing?.ativo)return existing;
    const now=new Date().toISOString();
    const candidate:Separador=existing?{...existing,ativo:true,updatedAt:now}:{id:`sep_${Date.now()}_${randomUUID()}`,nome:cleanNome,ativo:true,createdAt:now,updatedAt:now};
    if(firestoreOnlyRequested())await this.commitFreshSeparadores(existing?this.data.separadores.map(row=>row.id===candidate.id?candidate:row):[...this.data.separadores,candidate]);
    else if(await saveDocumentToFirestore('separadores',candidate.id,candidate)!==true)throw Error('Cadastro não confirmado no Firestore.');
    if(existing)Object.assign(existing,candidate);else this.data.separadores.push(candidate);
    this.persist();
    if(!firestoreOnlyRequested())void saveSeparadoresToUpstash(this.data.separadores).catch(()=>console.warn('Cache de separadores pendente; cadastro persistido no Firestore.'));
    return existing||candidate;
  }

  private async performUpdateSeparador(id: string, updates: Partial<{ nome: string; ativo: boolean }>): Promise<Separador | null> {
    const sep=this.data.separadores.find(s=>s.id===id);if(!sep)return null;
    if(updates.nome!==undefined&&!updates.nome.trim())throw Object.assign(Error('Informe o nome do separador.'),{statusCode:400});
    const candidate={...sep,...(updates.nome!==undefined?{nome:updates.nome.trim()}:{}),...(updates.ativo!==undefined?{ativo:updates.ativo}:{}),updatedAt:new Date().toISOString()};
    if(firestoreOnlyRequested())await this.commitFreshSeparadores(this.data.separadores.map(row=>row.id===id?candidate:row));
    else if(await saveDocumentToFirestore('separadores',id,candidate)!==true)throw Error('Alteração de separador não confirmada no Firestore.');
    const renamed=sep.nome!==candidate.nome;Object.assign(sep,candidate);
    if(renamed)for(const row of this.data.lancamentos)if(row.separador_id===id)row.separador_nome=candidate.nome;
    this.persist();
    if(!firestoreOnlyRequested())void saveSeparadoresToUpstash(this.data.separadores).catch(()=>console.warn('Cache de separadores pendente; alteração persistida no Firestore.'));
    return sep;
  }

  private async performBulkUpsertSeparadores(rows: { id?: string; nome: string; ativo?: boolean }[]): Promise<{ inserted: number; updated: number; total: number }> {
    const staged=this.data.separadores.map(row=>({...row}));
    let inserted = 0;
    let updated = 0;
    const now = new Date().toISOString();
    const toSave: Separador[] = [];

    for (const row of rows) {
      if (!row.nome || !row.nome.trim()) continue;
      const cleanName = row.nome.trim();
      const cleanId = row.id ? String(row.id).trim() : '';
      const isActive = row.ativo !== undefined ? Boolean(row.ativo) : true;

      let existing = cleanId ? staged.find(s => s.id.toLowerCase() === cleanId.toLowerCase()) : undefined;
      if (!existing) {
        existing = staged.find(s => s.nome.toLowerCase() === cleanName.toLowerCase());
      }

      if (existing) {
        existing.nome = cleanName;
        existing.ativo = isActive;
        existing.updatedAt = now;
        toSave.push(existing);
        updated++;
      } else {
        const newId = cleanId && !staged.some(s => s.id === cleanId)
          ? cleanId 
          : `sep_${Date.now()}_${randomUUID()}`;

        const newSep: Separador = {
          id: newId,
          nome: cleanName,
          ativo: isActive,
          createdAt: now,
          updatedAt: now
        };
        staged.push(newSep);
        toSave.push(newSep);
        inserted++;
      }
    }

    if (toSave.length > 0) {
      const unique=[...new Map(toSave.map(row=>[row.id,row])).values()];
      if(firestoreOnlyRequested())await this.commitFreshSeparadores(staged);
      else if(await batchSaveToFirestore('separadores',unique)!==unique.length)throw Error('Importação de separadores não confirmada no Firestore.');
    }
    const names=new Map(staged.map(row=>[row.id,row.nome]));
    this.data.separadores=staged;
    for(const row of this.data.lancamentos)if(names.has(row.separador_id))row.separador_nome=names.get(row.separador_id)!;
    this.persist();
    return { inserted, updated, total: this.data.separadores.length };
  }

  private async performDeleteSeparador(id: string): Promise<boolean> {
    const cleanId=(id||'').trim();if(!cleanId)return false;
    const removed=this.data.separadores.filter(row=>row.id.toLowerCase()===cleanId.toLowerCase()||row.nome.trim().toLowerCase()===cleanId.toLowerCase());
    if(!removed.length)return false;
    // Delete the selected IDs durably before publishing local removal. Errors
    // are propagated, never swallowed as a successful administrative action.
    if(firestoreOnlyRequested())await this.commitFreshSeparadores(this.data.separadores.filter(row=>!removed.some(r=>r.id===row.id)));
    else await batchDeleteFromFirestore('separadores',removed.map(row=>row.id));
    const tombstones=new Set(this.data.deleted_separadores||['flavia','flávia']);
    for(const row of removed){tombstones.add(row.id.toLowerCase());tombstones.add(row.nome.trim().toLowerCase());}
    tombstones.add(cleanId.toLowerCase());
    const ids=new Set(removed.map(row=>row.id));
    this.data.separadores=this.data.separadores.filter(row=>!ids.has(row.id));
    this.data.deleted_separadores=[...tombstones];this.persist();
    if(!firestoreOnlyRequested())void saveSeparadoresToUpstash(this.data.separadores).catch(()=>console.warn('Cache de separadores pendente; exclusão confirmada no Firestore.'));
    return true;
  }

  // --- Caixas Base ---
  private readonly caixasCacheInstance = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  private caixasCacheRevision = 0;

  public getCaixasBaseCacheVersion(): string {
    return `${this.caixasCacheInstance}-${this.caixasCacheRevision}`;
  }

  public getCaixasBase(): CaixaBase[] {
    // No modo Firestore-only, nunca recompor a base a partir de overlays Redis/legados.
    // O snapshot recuperado do Firestore representa as caixas existentes no sistema.
    if (firestoreOnlyRequested()) return this.data.caixas_base;
    if (!this.caixasBaseStatus.ready || (!this.pendingCaixas.length&&!this.primaryCaixas.length)) return this.data.caixas_base;
    if (this.combinedOfficial !== this.data.caixas_base || this.combinedPending !== this.pendingCaixas || this.combinedRevision !== this.caixasCacheRevision) {
      this.combinedRevision = this.caixasCacheRevision;
      this.combinedOfficial = this.data.caixas_base;
      this.combinedPending = this.pendingCaixas;
      const combined=combinarCaixasPendentes(this.data.caixas_base, this.pendingCaixas);
      this.combinedCaixas = this.primaryCaixas.length?mergePrimaryCaixas(combined,this.primaryCaixas):combined;
    }
    return this.combinedCaixas;
  }

  public getCaixasBaseStats(): { total: number; totalSeparadas: number; totalPendentes: number } {
    const list=this.getCaixasBase();
    // Firestore-only: estatísticas devem refletir exatamente as caixas do snapshot
    // autoritativo, nunca contagens legadas de nuvem ou overlays Redis.
    const total=firestoreOnlyRequested()?list.length:Math.max(this.cloudCaixasTotal,list.length);
    const totalSeparadas=this.boxStatsIndex.count(list,this.caixasCacheRevision,this.launchIndex.separatedCodes(this.data.lancamentos));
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
    const list=this.getCaixasBase();
    const totalBase=list.length;
    const term=options?.search?.toLowerCase().trim()||'';
    const limit=Math.min(50,Math.max(1,options?.limit??50));
    const offset=Math.max(0,options?.offset??0);
    const requestedPage=Math.floor(offset/limit)+1;
    const matches=(c:CaixaBase)=>!term||c.caixa.toLowerCase().includes(term)||c.pedido.toLowerCase().includes(term)||!!c.cep_entrega?.toLowerCase().includes(term)||!!c.rota?.toLowerCase().includes(term);
    const totalSeparadas=this.boxStatsIndex.count(list,this.caixasCacheRevision,this.launchIndex.separatedCodes(this.data.lancamentos));
    if(!term){
      const totalPages=Math.ceil(totalBase/limit)||1;
      const page=Math.min(requestedPage,totalPages);
      return {total:totalBase,totalBase,totalSeparadas,totalPendentes:totalBase-totalSeparadas,data:list.slice((page-1)*limit,page*limit),page,pageSize:limit,totalPages};
    }
    let total=0;
    let pageData:CaixaBase[]=[];
    const start=(requestedPage-1)*limit;
    for(const box of list){
      if(!matches(box))continue;
      if(total>=start&&pageData.length<limit)pageData.push(box);
      total++;
    }
    const totalPages=Math.ceil(total/limit)||1;
    const page=Math.min(requestedPage,totalPages);
    if(page!==requestedPage){
      const finalStart=(page-1)*limit;
      let position=0;pageData=[];
      for(const box of list){if(!matches(box))continue;if(position++>=finalStart)pageData.push(box);if(pageData.length===limit)break;}
    }
    const totalPendentes=totalBase-totalSeparadas;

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
    const sorted = [...this.getCaixasBase()].sort((a, b) => {
      const valA = (a as any).validade || a.data_captacao || '';
      const valB = (b as any).validade || b.data_captacao || '';
      return (!valA ? 1 : 0)-(!valB ? 1 : 0)||String(valA).localeCompare(String(valB))||a.id.localeCompare(b.id);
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

  private firebaseLookupBlockedUntil=0;
  private caixaMissCache=new Map<string,{version:string;until:number}>();
  private caixaLookupInFlight=new Map<string,Promise<CaixaBase|undefined>>();
  public async findCaixaByCode(caixaCode: string): Promise<CaixaBase | undefined> {
    if (!caixaCode) return undefined;
    await this.ensureCaixasAtualizadas();
    const clean=caixaCode.trim().toUpperCase();
    const inMem=this.findCaixaByCodeSync(clean);if(inMem)return inMem;
    const key=JSON.stringify([this.getCaixasBaseCacheVersion(),clean]);
    const existing=this.caixaLookupInFlight.get(key);
    if(existing){recordDbUsage('Firebase / consulta compartilhada de caixa',{skipped:1});return existing;}
    const task=this.findCaixaByCodeRemote(clean);
    this.caixaLookupInFlight.set(key,task);
    try{return await task;}finally{if(this.caixaLookupInFlight.get(key)===task)this.caixaLookupInFlight.delete(key);}
  }

  private async findCaixaByCodeRemote(clean:string):Promise<CaixaBase|undefined>{
    if(firebasePrimaryTarget())return this.findCaixaByCodeSync(clean); // Complete canonical RAM snapshot: never resurrect a stale Redis alias.


    // 1. Busca síncrona na memória local
    const inMem = this.findCaixaByCodeSync(clean);
    if (inMem) return inMem;

    // 2. Consulta no cluster Upstash Redis (Cache de altíssima velocidade)
    try {
      const fromRedis = await lookupRedisCaixa(clean);
      if (fromRedis?.caixa && fromRedis.pedido) {
        const rBox: CaixaBase = {
          id: fromRedis.id || `cx_${clean}`,
          caixa: fromRedis.caixa ? String(fromRedis.caixa).trim().toUpperCase() : clean,
          pedido: fromRedis.pedido ? String(fromRedis.pedido).trim() : '',
          itens: requirePositiveMaterials(fromRedis.itens),
          data_captacao: fromRedis.data_captacao || undefined,
          cep_entrega: fromRedis.cep_entrega,
          rota: fromRedis.rota,
          updatedAt: fromRedis.updatedAt || new Date().toISOString()
        };
        this.data.caixas_base = [rBox, ...this.data.caixas_base.filter(c => c.id !== rBox.id)];
        this.cloudCaixasTotal = this.data.caixas_base.length;
        this.caixasCacheRevision++;
        return rBox;
      }
    } catch (rErr) {
      console.warn('Notice querying Redis for caixa:', rErr);
    }

    // Only cache a real negative result after a successful authoritative lookup.
    // A quota error is not evidence that a box does not exist.
    const version=this.getCaixasBaseCacheVersion();
    const negative=this.caixaMissCache.get(clean);
    if(negative?.version===version && Date.now()<negative.until){recordDbUsage('Firebase / ausência já consultada',{skipped:1});return undefined;}
    if(process.env.REDIS_PRIMARY_TEMPORARY==='true'||Date.now()<this.firebaseLookupBlockedUntil)throw new Error('Consulta ao Firebase temporariamente indisponível; a caixa não foi classificada como avulsa.');
    // 3. Se não estiver em memória nem no Redis, consulta pontual e autoritativa no Firestore
    try {
      const dbFs = getFirestoreDb();
      if (!dbFs) throw new Error('Firestore indisponível para consultar a caixa.');
      {
        // 3a. Busca direta pelo Doc ID no Firestore (O(1), 1 leitura pontual)
        const docRefCx = doc(dbFs, 'caixas_base', `cx_${clean}`);
        const snapDocCx = await getDocFromServer(docRefCx);
        recordDbUsage('Firebase / busca pontual de caixa',{reads:1});
        if (snapDocCx.exists()) {
          const data = snapDocCx.data();
          const cloudBox: CaixaBase = {
            id: snapDocCx.id,
            caixa: data.caixa ? String(data.caixa).trim().toUpperCase() : clean,
            pedido: data.pedido ? String(data.pedido).trim() : '',
            itens: requirePositiveMaterials(data.itens),
            data_captacao: data.data_captacao || undefined,
            cep_entrega: data.cep_entrega,
            rota: data.rota,
            updatedAt: data.updatedAt || new Date().toISOString()
          };
          this.data.caixas_base = [cloudBox, ...this.data.caixas_base.filter(c => c.id !== cloudBox.id)];
          this.cloudCaixasTotal = this.data.caixas_base.length;
          this.caixasCacheRevision++;
          await updateRedisCaixa(cloudBox);
          console.log(`🔥 [Firestore Direct ID] Caixa ${clean} localizada na nuvem com ${cloudBox.itens} itens e sincronizada!`);
          return cloudBox;
        }

        const docRefClean = doc(dbFs, 'caixas_base', clean);
        const snapDocClean = await getDocFromServer(docRefClean);
        recordDbUsage('Firebase / busca pontual de caixa',{reads:1});
        if (snapDocClean.exists()) {
          const data = snapDocClean.data();
          const cloudBox: CaixaBase = {
            id: snapDocClean.id,
            caixa: data.caixa ? String(data.caixa).trim().toUpperCase() : clean,
            pedido: data.pedido ? String(data.pedido).trim() : '',
            itens: requirePositiveMaterials(data.itens),
            data_captacao: data.data_captacao || undefined,
            cep_entrega: data.cep_entrega,
            rota: data.rota,
            updatedAt: data.updatedAt || new Date().toISOString()
          };
          this.data.caixas_base = [cloudBox, ...this.data.caixas_base.filter(c => c.id !== cloudBox.id)];
          this.cloudCaixasTotal = this.data.caixas_base.length;
          this.caixasCacheRevision++;
          await updateRedisCaixa(cloudBox);
          console.log(`🔥 [Firestore Direct Clean] Caixa ${clean} localizada na nuvem com ${cloudBox.itens} itens e sincronizada!`);
          return cloudBox;
        }

        // 3b. Busca por campo 'caixa' (String e Number)
        const qCx = query(collection(dbFs, 'caixas_base'), where('caixa', '==', clean), limit(1));
        const snapCx = await getDocsFromServer(qCx);
        recordDbUsage('Firebase / busca pontual de caixa',{reads:Math.max(1,snapCx.size)});
        if (!snapCx.empty) {
          const docSnap = snapCx.docs[0];
          const data = docSnap.data();
          const cloudBox: CaixaBase = {
            id: docSnap.id,
            caixa: data.caixa ? String(data.caixa).trim().toUpperCase() : clean,
            pedido: data.pedido ? String(data.pedido).trim() : '',
            itens: requirePositiveMaterials(data.itens),
            data_captacao: data.data_captacao || undefined,
            cep_entrega: data.cep_entrega,
            rota: data.rota,
            updatedAt: data.updatedAt || new Date().toISOString()
          };
          this.data.caixas_base = [cloudBox, ...this.data.caixas_base.filter(c => c.id !== cloudBox.id)];
          this.cloudCaixasTotal = this.data.caixas_base.length;
          this.caixasCacheRevision++;
          await updateRedisCaixa(cloudBox);
          console.log(`🔥 [Firestore Query] Caixa ${clean} localizada na nuvem com ${cloudBox.itens} itens e sincronizada!`);
          return cloudBox;
        }

        // 3c. Busca por pedido
        const qPed = query(collection(dbFs, 'caixas_base'), where('pedido', '==', clean), limit(1));
        const snapPed = await getDocsFromServer(qPed);
        recordDbUsage('Firebase / busca pontual de caixa',{reads:Math.max(1,snapPed.size)});
        if (!snapPed.empty) {
          const docSnap = snapPed.docs[0];
          const data = docSnap.data();
          const cloudBox: CaixaBase = {
            id: docSnap.id,
            caixa: data.caixa ? String(data.caixa).trim().toUpperCase() : clean,
            pedido: data.pedido ? String(data.pedido).trim() : '',
            itens: requirePositiveMaterials(data.itens),
            data_captacao: data.data_captacao || undefined,
            cep_entrega: data.cep_entrega,
            rota: data.rota,
            updatedAt: data.updatedAt || new Date().toISOString()
          };
          this.data.caixas_base = [cloudBox, ...this.data.caixas_base.filter(c => c.id !== cloudBox.id)];
          this.cloudCaixasTotal = this.data.caixas_base.length;
          this.caixasCacheRevision++;
          await updateRedisCaixa(cloudBox);
          console.log(`🔥 [Firestore Query Pedido] Pedido ${clean} localizado na nuvem com ${cloudBox.itens} itens e sincronizado!`);
          return cloudBox;
        }
      }
    } catch (err) {
      if((err as {code?:string})?.code==='resource-exhausted')this.firebaseLookupBlockedUntil=Date.now()+30*60_000;
      console.error('Falha na consulta de caixa no Firestore:', err);
      throw new Error('Não foi possível consultar a Base Geral. Tente novamente; a caixa não foi classificada como avulsa.');
    }

    if(this.caixaMissCache.size>=2000)this.caixaMissCache.clear();
    this.caixaMissCache.set(clean,{version,until:Date.now()+60_000});
    return undefined;
  }

  private caixaLookupIndex = new CaixaLookupIndex<CaixaBase>();

  public findCaixaByCodeSync(caixaCode: string): CaixaBase | undefined {
    if (!caixaCode) return undefined;
    return this.caixaLookupIndex.find(this.getCaixasBase(), caixaCode);
  }

  private caixasWriteTail: Promise<void> = Promise.resolve();

  private runCaixasWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.caixasWriteTail.then(operation);
    this.caixasWriteTail = result.then(() => {}, () => {});
    return result;
  }

  public upsertCaixa(data: Omit<CaixaBase, 'id' | 'updatedAt'>,actorId='system'): Promise<{ caixa: CaixaBase; isNew: boolean }> {
    return this.runCaixasWrite(() => this.performUpsertCaixa(data,actorId));
  }

  public bulkUpsertCaixas(rows: { caixa: string; pedido: string; itens: number; data_captacao?: string; cep_entrega?: string; rota?: string }[],actorId='system'): Promise<{ inserted: number; updated: number; total: number; skipped:number; changedCaixas:CaixaBase[] }> {
    return this.runCaixasWrite(() => this.performBulkUpsertCaixas(rows,actorId));
  }

  public deleteCaixa(id: string): Promise<boolean> {
    return this.runCaixasWrite(() => this.performDeleteCaixa(id));
  }

  public clearAllCaixas(): Promise<void> {
    return this.runCaixasWrite(() => this.performClearAllCaixas());
  }

  public restoreFullDatabase(imported: Partial<DatabaseSchema>): Promise<{ success: boolean; restoredCounts: Record<string, number> }> {
    return this.runCaixasWrite(() => this.performRestoreFullDatabase(imported));
  }

  private async persistPrimaryCaixas(rows:Parameters<typeof planCaixasImport>[1],actorId:string){
    await this.ensureCaixasAtualizadas(true);
    const current=this.getCaixasBase();
    const {toSave,inserted,updated,skipped}=planCaixasImport(current,rows,new Date().toISOString());
    const byCode=new Map(current.map(row=>[row.caixa.trim().toUpperCase(),row]));
    if(updated||toSave.some(row=>byCode.has(row.caixa)&&!sameCaixa(byCode.get(row.caixa)!,row)))throw Object.assign(Error('Caixas existentes com dados divergentes. Nenhum registro foi sobrescrito.'),{statusCode:409});
    // Validate codes and IDs against the complete operational view; one order may contain multiple boxes.
    mergePrimaryCaixas(current,toSave);
    const saved=await commitPrimaryCaixas(getRedisClient(),this.primaryBaseRevision,this.primaryCaixasRevision,toSave,actorId);
    if(saved){
      this.primaryCaixas=mergePrimaryCaixas(this.primaryCaixas,saved.items);
      this.primaryCaixasRevision=saved.revision;this.caixasCacheRevision++;
      this.primaryCheckedUntil=0;
      recordDbUsage('Redis principal / importação durável',{writes:toSave.length,skipped});
      this.scheduleExcelWorkbookUpdate();
      resourceBudget.setPending(this.getCaixasBase().length-this.data.caixas_base.length);
    }
    return {inserted,updated:0,total:this.getCaixasBase().length,skipped,changedCaixas:toSave};
  }

  private async commitFreshCaixas(rows: CaixaBase[]): Promise<void> {
    const expected=this.freshOperationalRevisions.get('caixas_base');
    if(expected===undefined)throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
    const client=getFirestoreDb();
    if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const clean=JSON.parse(JSON.stringify(rows)) as CaixaBase[];
    const next=await createOperationalRepository(createFirestoreOperationalStorage(client)).replace('caixas_base',expected,clean);
    this.freshOperationalRevisions.set('caixas_base',next.revision);
  }

  private async performUpsertCaixa(caixaData: Omit<CaixaBase, 'id' | 'updatedAt'>,actorId='system'): Promise<{ caixa: CaixaBase; isNew: boolean }> {
    if(redisPrimaryEnabled()){
      const result=await this.persistPrimaryCaixas([caixaData],actorId);
      const caixa=this.getCaixasBase().find(row=>row.caixa===caixaData.caixa.trim().toUpperCase());
      if(!caixa)throw Error('Recuperação da caixa após confirmação Redis necessária.');
      return {caixa,isNew:result.inserted>0};
    }
    await this.ensureCaixasAtualizadas();
    if(caixaData.data_captacao!=null&&(typeof caixaData.data_captacao!=='string'||!Number.isFinite(Date.parse(caixaData.data_captacao))))throw Object.assign(Error('Data de captação inválida.'),{statusCode:400});
    const cleanCode = caixaData.caixa.trim().toUpperCase();
    const existing = this.data.caixas_base.find(c => c.caixa.trim().toUpperCase() === cleanCode);
    const savedCaixa: CaixaBase = {
      ...existing,
      ...caixaData,
      data_captacao: caixaData.data_captacao || existing?.data_captacao,
      id: existing?.id || `cx_${cleanCode.replace(/[^A-Za-z0-9_-]/g, '_')}`,
      caixa: cleanCode,
      pedido: caixaData.pedido.trim(),
      itens: requirePositiveMaterials(caixaData.itens),
      updatedAt: new Date().toISOString()
    };

    // Só publica a mudança na memória após a confirmação da gravação permanente.
    if(firestoreOnlyRequested()) {
      await this.commitFreshCaixas([savedCaixa,...this.data.caixas_base.filter(c=>c.caixa.trim().toUpperCase()!==cleanCode)]);
    } else {
      await saveDocumentToFirestore('caixas_base', savedCaixa.id, savedCaixa);
      await unmarkCaixaDeletedInFirestore(savedCaixa.id, cleanCode);
      await confirmarAlteracoesCaixasUpstash([savedCaixa]);
    }
    this.data.caixas_base = [savedCaixa, ...this.data.caixas_base.filter(c => c.caixa.trim().toUpperCase() !== cleanCode)];
    this.cloudCaixasTotal = this.data.caixas_base.length;
    this.caixasCacheRevision++;
    this.persist();
    return { caixa: savedCaixa, isNew: !existing };
  }

  private async performBulkUpsertCaixas(rows: { caixa: string; pedido: string; itens: number; data_captacao?: string; cep_entrega?: string; rota?: string }[],actorId='system'): Promise<{ inserted: number; updated: number; total: number; skipped:number; changedCaixas:CaixaBase[] }> {
    if(redisPrimaryEnabled())return this.persistPrimaryCaixas(rows,actorId);
    await this.ensureCaixasAtualizadas();
    const {toSave,inserted,updated,skipped}=planCaixasImport(this.data.caixas_base,rows,new Date().toISOString());
    recordDbUsage('Firebase / importação da Base Geral',{skipped});
    console.info('[Consumo] importação Base Geral:',JSON.stringify({recebidas:rows.length,inseridas:inserted,alteradas:updated,ignoradas:skipped}));
    // Não apresenta importação como concluída antes de confirmar a persistência.
    if (toSave.length > 0) {
      const changed = new Map(toSave.map(c => [c.caixa.trim().toUpperCase(), c]));
      if(firestoreOnlyRequested()) {
        await this.commitFreshCaixas([...changed.values(),...this.data.caixas_base.filter(c=>!changed.has(c.caixa.trim().toUpperCase()))]);
      } else {
        const saved = await batchSaveToFirestore('caixas_base', toSave);
        if (saved !== toSave.length) throw new Error('A importação não foi confirmada integralmente pelo Firestore.');
        await confirmarAlteracoesCaixasUpstash(toSave);
      }
      this.data.caixas_base = [
        ...changed.values(),
        ...this.data.caixas_base.filter(c => !changed.has(c.caixa.trim().toUpperCase()))
      ];
      this.cloudCaixasTotal = this.data.caixas_base.length;
      this.caixasCacheRevision++;
      this.persist();
    }
    return { inserted, updated, total: this.data.caixas_base.length, skipped,changedCaixas:toSave };
  }

  private async performDeleteCaixa(id: string): Promise<boolean> {
    if(redisPrimaryEnabled())throw Object.assign(Error('Operação destrutiva suspensa na contingência Redis.'),{statusCode:503});
    await this.ensureCaixasAtualizadas();
    if (this.pendingCaixas.length) throw new Error('Concilie a importação pendente antes de excluir caixas.');
    const cleanId = (id || '').trim();
    const index = this.data.caixas_base.findIndex(c => c.id === cleanId || c.caixa.toUpperCase() === cleanId.toUpperCase());
    if (index === -1) return false;
    const removed = this.data.caixas_base[index];
    if(firestoreOnlyRequested()) {
      await this.commitFreshCaixas(this.data.caixas_base.filter(c=>c.id!==removed.id));
    } else {
      await deleteDocumentFromFirestore('caixas_base', removed.id);
      await confirmarAlteracoesCaixasUpstash([], [removed]);
    }
    this.data.caixas_base = this.data.caixas_base.filter(c => c.id !== removed.id);
    this.cloudCaixasTotal = this.data.caixas_base.length;
    this.caixasCacheRevision++;
    this.persist();
    if(!firestoreOnlyRequested()) {
      await markCaixaDeletedInFirestore(removed.id, removed.caixa);
      await removeRedisCaixa(removed.id, removed.caixa);
    }
    return true;
  }

  private async performClearAllCaixas(): Promise<void> {
    if(redisPrimaryEnabled())throw Object.assign(Error('Operação destrutiva suspensa na contingência Redis.'),{statusCode:503});
    await this.ensureCaixasAtualizadas();
    if (this.pendingCaixas.length) throw new Error('Concilie a importação pendente antes de limpar a base.');
    const ids = this.data.caixas_base.map(c => c.id);
    if (ids.length > 0) {
      if(firestoreOnlyRequested()) await this.commitFreshCaixas([]);
      else {
        await batchDeleteFromFirestore('caixas_base', ids);
        await confirmarAlteracoesCaixasUpstash([], this.data.caixas_base);
      }
    }
    this.data.caixas_base = [];
    this.cloudCaixasTotal = 0;
    this.caixasCacheRevision++;
    this.persist();
  }

  // --- Lancamentos ---
  public getLancamentos(): Lancamento[] {
    this.requireLancamentosReady();
    return this.launchIndex.ordered(this.data.lancamentos);
  }

  public getLancamentosByCaixa(caixaCode: string): Lancamento[] {
    const clean = caixaCode.trim().toUpperCase();
    return this.launchIndex.candidates(this.data.lancamentos,[clean]).filter(l => areCodesMatching(l.caixa, clean) || areCodesMatching(l.pedido, clean));
  }

  public findDuplicateLancamento(caixaCode: string, pedidoCode?: string): Lancamento | undefined {
    const cleanCaixa = caixaCode.trim().toUpperCase();
    const cleanPedido = pedidoCode ? pedidoCode.trim().toUpperCase() : '';

    const baseBox = this.findCaixaByCodeSync(cleanCaixa) || (cleanPedido ? this.findCaixaByCodeSync(cleanPedido) : undefined);
    const knownCaixa = baseBox?.caixa?.trim().toUpperCase();
    const knownPedido = baseBox?.pedido?.trim().toUpperCase();

    return this.launchIndex.duplicate(this.data.lancamentos,cleanCaixa,cleanPedido,knownCaixa,knownPedido,areCodesMatching);
  }

  private pickingBaseIndex=new PickingBaseIndex();
  private pickingRemoteCursor=0;
  private pickingAutomaticLookupCooldown=new PickingAutomaticLookupCooldown();
  private pickingRemoteBlockedUntil=0;
  private pickingRemoteLast?:{consultados:number;encontrados:number;ausentes:number;divergentes:number;invalidos:number;indisponiveis:number;atualizadoEm:string};
  private pickingRemoteTail:Promise<void>=Promise.resolve();
  private pickingRemoteJobs=0;
  private async resolvePickingBaseMissing(rows:readonly Identification[]){
    const snapshot=this.getCaixasBase();
    const missing=rows.filter(row=>this.pickingBaseIndex.resolve(snapshot,row).kind==='missing');
    const unavailable=()=>new Map<string,RemoteOutcome>(missing.map(row=>[pickingRemoteKey(row),{kind:'unavailable'}]));
    let outcomes=new Map<string,RemoteOutcome>();
    if(!missing.length)return {snapshot,outcomes};
    // A healthy Redis snapshot and its complements are the operational source
    // during contingency. Absence here must never trigger a Firebase lookup.
    if(redisPrimaryEnabled()||firestoreOnlyRequested())return {snapshot,outcomes:new Map<string,RemoteOutcome>(missing.map(row=>[
      pickingRemoteKey(row),this.caixasBaseStatus.ready?{kind:'missing'}:{kind:'unavailable'}
    ]))};
    if(isFirestoreQuotaContingency())return {snapshot,outcomes:unavailable()};
    if(this.pickingRemoteJobs>=2||Date.now()<Math.max(this.pickingRemoteBlockedUntil,this.firebaseLookupBlockedUntil))return {snapshot,outcomes:unavailable()};
    this.pickingRemoteJobs++;
    const job=this.pickingRemoteTail.then(async()=>{
      if(isFirestoreQuotaContingency()||Date.now()<Math.max(this.pickingRemoteBlockedUntil,this.firebaseLookupBlockedUntil))return unavailable();
      return resolvePickingMissing(missing,{
        revision:async()=>{try{return await getCaixasRevision();}catch(error){if(String((error as {code?:string})?.code||'').includes('resource-exhausted'))this.firebaseLookupBlockedUntil=Date.now()+30*60_000;throw error;}},
        lookup:async(field,value)=>{
          const dbFs=getFirestoreDb();if(!dbFs)throw Error('Firebase indisponível');
          try{
            const found=await getDocsFromServer(query(collection(dbFs,'caixas_base'),where(field,'in',[value,Number(value)]),limit(2)));
            recordDbUsage('Firebase / consulta exata de picking',{reads:Math.max(1,found.size)});
            return found.docs.map(d=>({...d.data(),id:d.id}) as {id:string;caixa:string;pedido:string;itens:unknown});
          }catch(error){if(String((error as {code?:string})?.code||'').includes('resource-exhausted'))this.firebaseLookupBlockedUntil=Date.now()+30*60_000;throw error;}
        }
      });
    });
    this.pickingRemoteTail=job.then(()=>{},()=>{});
    try{outcomes=await job;}finally{this.pickingRemoteJobs--;}
    const count=(kind:RemoteOutcome['kind'])=>[...outcomes.values()].filter(x=>x.kind===kind).length;
    this.pickingRemoteLast={consultados:missing.length,encontrados:count('confirmed'),ausentes:count('missing'),divergentes:count('conflict'),invalidos:count('invalid'),indisponiveis:count('unavailable'),atualizadoEm:new Date().toISOString()};
    if(count('unavailable'))this.pickingRemoteBlockedUntil=Date.now()+60_000;
    console.info('[Picking] Consulta pontual à base:',JSON.stringify(this.pickingRemoteLast));
    return {snapshot,outcomes};
  }
  private pickingOutcome(row:Identification,remote:{snapshot:CaixaBase[];outcomes:Map<string,RemoteOutcome>}):RemoteOutcome{
    const current=this.getCaixasBase();
    return selectPickingOutcome(this.pickingBaseIndex.resolve(current,row),remote.outcomes.get(pickingRemoteKey(row)),current===remote.snapshot);
  }
  public async conferirBasePicking(input:unknown){
    const rows=parsePickingBaseCheck(input);
    await this.ensureCaixasAtualizadas();await this.recoverPickingBaseVerification();
    if(!this.caixasBaseStatus.ready)throw Object.assign(Error('Base Geral indisponível.'),{statusCode:503});
    const remote=await this.resolvePickingBaseMissing(rows);
    return {resultados:rows.map(row=>{const local=this.pickingBaseIndex.resolve(this.getCaixasBase(),row);const result=this.pickingOutcome(row,remote);return {...row,...result,origem:firestoreOnlyRequested()?'firestore-operacional':redisPrimaryEnabled()?'redis-operacional':local.kind==='missing'?'consulta-remota':'copia-local'};})};
  }
  private pickingCursor=0;
  private pickingIsolating=0;
  private pickingLastRun?:{conferidos:number;confirmados:number;falhas:number;atualizadoEm:string};
  private lancamentosWriteTail: Promise<void> = Promise.resolve();
  private lancamentosWritesPending=0;

  private runLancamentosWrite<T>(operation: () => Promise<T>): Promise<T> {
    // These paths still call the Redis journal. Fail closed until every write is
    // connected to a durable Firestore transaction; never acknowledge RAM-only writes.
    if (firestoreOnlyRequested()) {
      return Promise.reject(Object.assign(new Error("FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED"), {code:"FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED",statusCode:503}));
    }
    if (this.lancamentosRecoveryBlocked || this.reiniciosRecoveryBlocked) {
      return Promise.reject(Object.assign(new Error("Histórico de lançamentos ou zeragens indisponível."), { status: 503, statusCode: 503 }));
    }
    this.lancamentosWritesPending++;
    const result = this.lancamentosWriteTail.then(() => { this.requireLancamentosReady(); return operation(); }).finally(()=>{this.lancamentosWritesPending--;});
    this.lancamentosWriteTail = result.then(() => {}, () => {});
    return result;
  }

  /** Confirm actual picking rows with the existing permanent journal, without
   * inventing item quantities or beep times. This is a level-3 admin operation. */
  public async importarPickingAdministrativo(input: unknown, actor: {name:string;email:string}) {
    const bad=(message:string,statusCode=400)=>Object.assign(new Error(message),{statusCode});
    // Firestore-only picking commits to the revision-checked operational journal.
    if(!firestoreOnlyRequested()&&!this.contingenciaAtiva()&&!firebasePrimaryTarget())throw bad('Importação administrativa exige um diário durável confirmado.',503);
    const body=input as {rows?:unknown;allowProvisional?:unknown;day?:unknown;allowInactiveHistorical?:unknown;captureMode?:unknown;correctProductionDate?:unknown};
    if(!body||!Array.isArray(body.rows)||body.rows.length<1||body.rows.length>32)throw bad('Informe de 1 a 32 pedidos por lote.');
    const today=getSaoPauloDateStr(Date.now());
    const day=typeof body.day==='string'?parsePickingDate(body.day):null;
    if(!day||day!==body.day||day>today)throw bad('Informe uma data operacional válida e não futura.');
    const gaps=this.missingLaunchMonths.map(x=>x.month);
    if(gaps.length && !pickingAllowedWithHistoryGap(gaps,day,day))throw bad('A data de produção está em mês indisponível ou anterior; selecione um período posterior ao histórico ausente.',503);
    const rows=body.rows.map((raw:any)=>{
      if(!raw||typeof raw.caixa!=='string'||typeof raw.pedido!=='string'||typeof raw.name!=='string'||(!/^\d{10}$/.test(raw.caixa)||/^0+$/.test(raw.caixa))||!((/^\d{9}$/.test(raw.pedido)&&!/^0+$/.test(raw.pedido))||raw.pedido==='0'||raw.pedido==='')||!raw.name.trim()||raw.name.length>120)throw bad('Caixa, pedido ou colaborador inválido.');
      const captureDay=raw.captureDay===undefined?undefined:typeof raw.captureDay==='string'?parsePickingDate(raw.captureDay):null;
      if(captureDay===null||(captureDay&&captureDay>day))throw bad('Data de captação inválida ou posterior à produção.');
      return {caixa:raw.caixa,pedido:raw.pedido==='0'?'':raw.pedido,name:normalizePickingName(raw.name),...(captureDay?{captureDay}:{})};
    }).sort((a,b)=>a.caixa.localeCompare(b.caixa));
    const known=rows.filter(r=>r.pedido);
    if(new Set(rows.map(r=>r.caixa)).size!==rows.length||new Set(known.map(r=>r.pedido)).size!==known.length)throw bad('Caixas ou pedidos repetidos no lote.');
    // A caixa sem pedido informado pode ser confirmada pela identificação exata na Base Geral.
    const payload={day,rows,allowProvisional:body.allowProvisional===true,...(body.allowInactiveHistorical===true?{allowInactiveHistorical:true}:{}),...(body.captureMode===true?{captureMode:true}:{}),...(body.correctProductionDate===true?{correctProductionDate:true}:{})};
    const identity=confirmationIdentity('picking-admin-v1',payload,'picking_'+createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
    await this.ensureCaixasAtualizadas();
    await this.recoverPickingBaseVerification();
    if(!this.caixasBaseStatus.ready)throw bad('Base Geral indisponível; nenhuma gravação foi realizada.',503);
    // Only unresolved rows require remote reads; no network lookup inside the operational write lock.
    const remote=await this.resolvePickingBaseMissing(rows.filter(row=>!this.launchIndex.candidates(this.data.lancamentos,[row.caixa,row.pedido]).some(old=>old.caixa===row.caixa&&!old.pedidoPendente&&old.pedido===row.pedido)));
    return (firestoreOnlyRequested()?this.runFreshConfirmationWrite.bind(this):this.runLancamentosWrite.bind(this))(async()=>{
      if(day>getSaoPauloDateStr(Date.now()))throw bad('Data futura.');
      if(!this.caixasBaseStatus.ready)throw bad('Base Geral indisponível; nenhuma gravação foi realizada.',503);
      const prior=firestoreOnlyRequested()?null:await readContingencia(identity);
      if(prior){
        const stillPresent=prior.rows.every(row=>this.data.lancamentos.some(old=>old.id===row.id&&old.caixa===row.caixa&&old.pedido===row.pedido&&old.separador_id===row.separador_id));
        if(!stillPresent)throw bad('Lote anterior alterado; confira o histórico antes de repetir.',409);
        // Recheck all rows, including previously existing pending boxes, after a safe replay.
      }
      const additions:Lancamento[]=[],replacements:Array<{original:Lancamento;next:Lancamento}>=[];
      let existing=0;
      const now=new Date().toISOString();
      // Midnight is a date anchor only, never counted as a real scan.
      const data=new Date(day+'T00:00:00-03:00').toISOString();
      const seen:string[]=[];
      const pendencias:Array<{caixa:string;pedido:string;motivo:string;status:number}>=[];
      for(const input of rows){
        try{
        const resolved=this.pickingOutcome(input,remote);
        if(resolved.kind==='conflict')throw bad('Caixa/pedido divergente ou não único na Base Geral: '+input.caixa,409);
        const entry={...input,pedido:resolved.kind==='confirmed'?resolved.pedido:input.pedido};
        const matches=this.data.separadores.filter(sep=>normalizePickingName(sep.nome)===entry.name);
        if(matches.length!==1)throw bad('Cadastro de colaborador não confirmado: '+entry.name,409);
        const sep=matches[0];
        const hits=this.launchIndex.candidates(this.data.lancamentos,[entry.caixa,entry.pedido]).filter(row=>areCodesMatching(row.caixa,entry.caixa)||areCodesMatching(row.pedido,entry.pedido)||areCodesMatching(row.caixa,entry.pedido)||areCodesMatching(row.pedido,entry.caixa));
        const old=hits.length===1?hits[0]:undefined;
        const corrigirData=!!old&&body.captureMode===true&&body.correctProductionDate===true&&old.caixa===entry.caixa&&old.separador_id===sep.id&&old.pedido===input.pedido&&isPickingProductionDateCorrection(old,data,entry.captureDay);
        if(hits.length&&(!old||old.caixa!==entry.caixa||old.separador_id!==sep.id||(!corrigirData&&body.captureMode!==true&&getSaoPauloDateStr(Date.parse(old.data))!==day)||(old.pedido&&entry.pedido&&old.pedido!==entry.pedido)))throw bad('Lançamento existente divergente: '+entry.caixa,409);
        if(old&&corrigirData&&gaps.length)throw bad('Correção retroativa de lançamento existente indisponível enquanto houver lacuna histórica: '+entry.caixa,503);
        if(old&&corrigirData){replacements.push({original:old,next:{...old,data,dataCaptacao:'2026-12-07',updatedAt:now}});continue;}
        if(old&&body.correctProductionDate===true&&getSaoPauloDateStr(Date.parse(old.data))!==day)throw bad('Caixa não elegível para correção automática da data: '+entry.caixa,409);
        if(old&&!old.pedidoPendente){existing++;continue;}
        if(old&&old.pedidoPendente&&!entry.pedido){existing++;continue;}
        if(!sep.ativo&&!(day<today&&body.allowInactiveHistorical===true))throw bad('Colaborador inativo: '+entry.name,409);
        if(old&&old.pedidoPendente&&this.launchIndex.candidates(this.data.lancamentos,[entry.caixa,entry.pedido]).some(row=>row.id!==old.id))throw bad('Identificação já utilizada: '+entry.caixa,409);
        if(!old&&this.findDuplicateLancamento(entry.caixa,entry.pedido))throw bad('Identificação já utilizada: '+entry.caixa,409);
        if(seen.some(code=>areCodesMatching(code,entry.caixa)||areCodesMatching(code,entry.pedido))||areCodesMatching(entry.caixa,entry.pedido))throw bad('Identificação repetida dentro do lote: '+entry.caixa,409);
        seen.push(entry.caixa);if(entry.pedido)seen.push(entry.pedido);
        const valid=resolved.kind==='confirmed';
        if(gaps.length){
          const box=this.findCaixaByCodeSync(entry.caixa);
          if(!valid||!pickingAllowedWithHistoryGap(gaps,day,box?.data_captacao))throw bad('Não foi possível confirmar captação posterior ao histórico indisponível e materiais na Base Geral Redis: '+entry.caixa+'. Confira a caixa e o pedido antes de repetir.',503);
        }
        if(resolved.kind==='unavailable')throw bad('Consulta à fonte permanente indisponível ou base alterada durante a conferência: '+entry.caixa+'. Não é ausência confirmada; repita o lote.',503);
        if(!valid&&body.allowProvisional!==true)throw bad((resolved.kind==='invalid'?'Quantidade ou identificação inválida na Base Geral: ':'Caixa sem correspondência na fonte consultada: ')+entry.caixa+'. Autorize provisórios ou confira a base.',409);
        if(old&&old.pedido===entry.pedido&&!valid){existing++;continue;}
        const values={pedido:entry.pedido,itens:resolved.kind==='confirmed'?resolved.itens:0,pedidoPendente:!valid,observacoes:valid?'Importação administrativa de picking; horário não informado.':'Provisório de picking; pedido ou materiais aguardando confirmação; horário não informado.'};
        if(old){replacements.push({original:old,next:{...old,...values,updatedAt:now}});continue;}
        additions.push({id:'lanc_'+randomUUID(),data,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,...values,pickingSemHorario:true,...(entry.captureDay?{dataCaptacao:entry.captureDay}:{}),autor:actor.name,autor_email:actor.email,createdAt:now});
        }catch(error:any){if(!error?.statusCode)throw error;pendencias.push({caixa:input.caixa,pedido:input.pedido,motivo:error.message,status:error.statusCode});}
      }
      if(pendencias.length)throw Object.assign(bad(pendencias.length+' pendência(s) no lote; nenhum registro deste lote foi alterado. '+pendencias.map(p=>p.motivo).join(' · '),pendencias.some(p=>p.status===503)?503:409),{pendencias});
      const updated=replacements.map(p=>p.next);
      const response={lancamentos:additions,atualizados:updated,totalInserted:additions.length,totalUpdated:updated.length,duplicatesCount:existing,provisorios:[...additions,...updated].filter(row=>row.pedidoPendente).length,itens:additions.reduce((n,row)=>n+row.itens,0)+updated.reduce((n,row)=>n+row.itens,0)};
      if(!additions.length&&!updated.length)return response;
      if(prior&&additions.length)throw bad('Lote anterior divergente; confira o histórico.',409);
      if(firestoreOnlyRequested()){
        // Revision-checked Firestore transaction: no Redis journal or partial writes.
        const expected=this.freshOperationalRevisions.get('lancamentos');
        if(expected===undefined)throw bad('FIRESTORE_OPERATIONAL_NOT_RECOVERED',503);
        const db=getFirestoreDb();
        if(!db)throw bad('FIRESTORE_OPERATIONAL_UNAVAILABLE',503);
        const patch=new Map(updated.map(row=>[row.id,row]));
        const nextRows=[...this.data.lancamentos.map(row=>patch.get(row.id)||row),...additions];
        const saved=await createOperationalRepository(createFirestoreOperationalStorage(db)).replace('lancamentos',expected,JSON.parse(JSON.stringify(nextRows)));
        this.freshOperationalRevisions.set('lancamentos',saved.revision);
        this.data.lancamentos=nextRows;
        this.launchIndex.invalidate();
        return response;
      }
      if(updated.length){
        // A later material confirmation of the same order is a separate audited transition.
        const transition={payload,changes:replacements.map(({original,next})=>({id:original.id,from:[original.pedido,original.itens,original.pedidoPendente,original.data],to:[next.pedido,next.itens,next.pedidoPendente,next.data]}))};
        const completionIdentity=confirmationIdentity('picking-admin-completion-v1',transition,'picking_complete_'+createHash('sha256').update(JSON.stringify(transition)).digest('hex'));
        await reconciliarDiarioPicking(completionIdentity,additions,replacements,response);
        const patch=new Map(updated.map(row=>[row.id,row]));
        this.data.lancamentos=this.data.lancamentos.map(row=>patch.get(row.id)||row);
        this.launchIndex.invalidate();
        await sharePointOutbox.stage(updated).catch(()=>console.warn('[SharePoint] Complementos serão recuperados pela reconciliação.'));
      }else{
        const saved=await commitContingencia(identity,additions,response,[]);
        this.pendingLancamentosCount+=saved.rows.length;
        await this.publishConfirmedLancamentos(saved.rows,[],true);
        return saved.response;
      }
      this.pendingLancamentosCount+=additions.length;
      await this.publishConfirmedLancamentos(additions,[],true);
      return response;
    });
  }

  /** Read-only status: current memory snapshot, no extra reads or invented quantities. */
  public getPickingReconciliationStatus(){
    this.requireLancamentosReady();
    const pending=this.data.lancamentos.filter(row=>row.pedidoPendente);
    const counts={conciliaveis:0,semBase:0,divergentes:0,invalidos:0};
    for(const row of pending){
      const result=this.pickingBaseIndex.resolve(this.getCaixasBase(),row);
      if(result.kind==='confirmed'&&planPickingCompletion(row,result,this.launchIndex.candidates(this.data.lancamentos,[row.caixa,result.pedido]).some(other=>other.id!==row.id),row.updatedAt||row.data))counts.conciliaveis++;
      else if(result.kind==='missing')counts.semBase++;
      else if(result.kind==='invalid')counts.invalidos++;
      else counts.divergentes++;
    }
    const day=getSaoPauloDateStr(Date.now());
    const divergenciasConfirmados={pedidos:0,itensLancados:0,itensBase:0,semCorrespondencia:0};
    for(const row of this.data.lancamentos){
      if(row.pedidoPendente||!row.pickingSemHorario||getSaoPauloDateStr(Date.parse(row.data))!==day)continue;
      const result=this.pickingBaseIndex.resolve(this.getCaixasBase(),row);
      if(result.kind!=='confirmed'){divergenciasConfirmados.semCorrespondencia++;continue;}
      if(result.itens!==row.itens){divergenciasConfirmados.pedidos++;divergenciasConfirmados.itensLancados+=row.itens;divergenciasConfirmados.itensBase+=result.itens;}
    }
    return {pendentes:pending.length,...counts,divergenciasConfirmados,baseOficial:this.data.caixas_base.length,baseComplementar:this.getCaixasBase().length-this.data.caixas_base.length,baseOperacional:this.getCaixasBase().length,ultimaConsultaRemota:this.pickingRemoteLast,basePronta:this.caixasBaseStatus.ready,baseValidada:this.caixasBaseStatus.validated===true,ultimaExecucao:this.pickingLastRun};
  }

  /** Bounded, durable completion of existing provisional rows. No new launch,
   * no changed date/operator, and no fabricated scan time. */
  public async reconciliarPickingAutomatico(){
    // Automatic reconciliation still uses the Redis journal. In Firestore-only,
    // do not perform remote lookups or enter a write path that cannot commit.
    // Pending rows remain intact for explicit, durable reconciliation later.
    if(firestoreOnlyRequested())return [];
    if(this.lancamentosWritesPending||(!this.contingenciaAtiva()&&!firebasePrimaryTarget())||!this.caixasBaseStatus.ready||!this.data.lancamentos.some(row=>row.pedidoPendente))return [];
    await this.ensureCaixasAtualizadas();
    await this.recoverPickingBaseVerification();
    if(this.lancamentosWritesPending)return [];
    // Advance a separate cursor through missing records; no more than four remote checks per cycle.
    const pendingRemote=this.data.lancamentos.filter(row=>row.pedidoPendente&&this.pickingBaseIndex.resolve(this.getCaixasBase(),row).kind==='missing');
    this.pickingAutomaticLookupCooldown.prune(pendingRemote);
    const eligible=process.env.PICKING_AUTO_REMOTE_LOOKUP==='true'&&!isFirestoreQuotaContingency()?pendingRemote.filter(row=>this.pickingAutomaticLookupCooldown.eligible(row,Date.now())):[];
    const remoteRows:Identification[]=[];
    for(let i=0;i<Math.min(4,eligible.length);i++){remoteRows.push(eligible[this.pickingRemoteCursor%eligible.length]);this.pickingRemoteCursor=(this.pickingRemoteCursor+1)%eligible.length;}
    const remote=await this.resolvePickingBaseMissing(remoteRows);
    for(const row of remoteRows)this.pickingAutomaticLookupCooldown.record(row,remote.outcomes.get(pickingRemoteKey(row)),Date.now());
    if(this.lancamentosWritesPending)return []; // Give existing operator writes priority.
    return this.runLancamentosWrite(async()=>{
      if(!this.caixasBaseStatus.ready)return [];
      const pending=this.data.lancamentos.filter(row=>row.pedidoPendente);
      if(!pending.length){this.pickingCursor=0;return [];}
      const replacements:Array<{original:Lancamento;next:Lancamento}>=[];
      const now=new Date().toISOString();
      let checked=0,failures=0;
      const limit=this.pickingIsolating>0?1:4;
      if(this.pickingIsolating>0)this.pickingIsolating--;
      const reserved=new Set<string>();
      const preferred=pending.filter(row=>remote.outcomes.get(pickingRemoteKey(row))?.kind==='confirmed');
      const scanLimit=Math.min(128+preferred.length,pending.length+preferred.length);
      const visited=new Set<string>();
      while(checked<scanLimit&&replacements.length<limit){
        const fromPreferred=preferred.length>0;
        const original=preferred.shift()||pending[this.pickingCursor%pending.length];
        if(!fromPreferred)this.pickingCursor=(this.pickingCursor+1)%pending.length;
        checked++;
        if(visited.has(original.id))continue;visited.add(original.id);
        const result=this.pickingOutcome(original,remote);
        if(result.kind!=='confirmed')continue;
        const collision=reserved.has(result.pedido)||this.launchIndex.candidates(this.data.lancamentos,[original.caixa,result.pedido]).some(row=>row.id!==original.id);
        const next=planPickingCompletion(original,result,collision,now);
        if(next){reserved.add(result.pedido);replacements.push({original,next});}
      }
      if(!replacements.length){this.pickingLastRun={conferidos:checked,confirmados:0,falhas:0,atualizadoEm:now};return [];}
      const transition={changes:replacements.map(({original,next})=>({id:original.id,from:[original.pedido,original.itens,original.data],to:[next.pedido,next.itens,next.data]})).sort((a,b)=>a.id.localeCompare(b.id))};
      const identity=confirmationIdentity('picking-auto-completion-v1',transition,'picking_auto_'+createHash('sha256').update(JSON.stringify(transition)).digest('hex'));
      let updated=replacements.map(p=>p.next);
      try{
        await reconciliarDiarioPicking(identity,[],replacements,{lancamentos:[],atualizados:updated,totalInserted:0,totalUpdated:updated.length});
      }catch{
        // A timeout may happen after the atomic write. Read back only exact,
        // audited completions; all other rows stay pending and rotate.
        updated=await recoverPickingCompletions(replacements).catch(()=>[]);
        failures=replacements.length-updated.length;
        if(failures)this.pickingIsolating=8;
        if(!updated.length){
          this.pickingLastRun={conferidos:checked,confirmados:0,falhas:failures,atualizadoEm:now};
          console.warn('[Picking] Conciliação automática não confirmada; diário preservado.');
          return [];
        }
      }
      const patch=new Map(updated.map(row=>[row.id,row]));
      this.data.lancamentos=this.data.lancamentos.map(row=>patch.get(row.id)||row);
      this.launchIndex.invalidate();
      await Promise.allSettled([sharePointOutbox.stage(updated),this.publishConfirmedLancamentos([],[],true)]);
      this.pickingLastRun={conferidos:checked,confirmados:updated.length,falhas:failures,atualizadoEm:now};
      console.info('[Picking] Conciliação automática:',JSON.stringify(this.pickingLastRun));
      return updated;
    });
  }

  public async importarLoteContingencia(raw: string) {
    // Historical contingency batches still use Redis-specific journals.
    if(firestoreOnlyRequested())throw Object.assign(new Error('FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED'),{statusCode:503});
    if (!modoContingencia()) throw new Error('Contingência não habilitada.');
    this.requireLancamentosReady();
    const input = JSON.parse(raw);
    if(input?.id==='admin_20261207_lista_479_v1')return this.registrarLista479();
    if(input?.id==='admin_20261207_adicional_64_v1')return this.registrarLista479(true);
    if(input?.id==='admin_20261204_adicional_24_v1')return this.registrarAdicional24();
    if(input?.id==='admin_20261204_adicional_32_v1')return this.registrarAdicional32();
    if(input?.id==='admin_20261204_lista_673_v1')return this.reconciliarLista673();
    if(input?.id==='admin_20261204_reconciliar_474_v1')return this.reconciliar474(input.groups);
    if(input?.id==='admin_20261204_adicional_55_v1'&&input?.additional===true)return this.registrarAdicional55(input.rows);
    if(input?.id==='admin_20261204_adicional_53_v1'&&input?.additional===true)return this.registrarAdicional53(input.rows);
    if (input?.id === 'admin_20261204_adicional_63_v1' && input?.additional === true) return this.registrarAdicional63(input.rows);
    if (input?.id === 'admin_20261204_adicional_57_v1' && input?.additional === true) return this.registrarAdicional57(input.rows);
    if (input?.id === 'admin_20261204_lucas_provisorios_21_v1' && input?.provisional === true) return this.registrarLucasProvisorios(input.caixas);
    if (input?.id === 'admin_20261204_itallo_gustavo_3_v1' && input?.transfer === true) return this.corrigirTresGustavo(input.pairs);
    if (input?.id === 'admin_20261203_itallo_retirada_29_v1' && input?.remove === true) return this.retirarItalloAdministrativo(input.pairs);
    if (input?.id === 'admin_20261203_transfer_31_v1' && input?.transfer === true) return this.transferirLoteAdministrativo(input.pairs);
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(input.id || '') || !Array.isArray(input.groups) || !input.groups.length || input.groups.some((g: any) => typeof g?.name !== 'string' || !Array.isArray(g.pairs))) throw new Error('Lote administrativo inválido.');
    const total = input.groups.reduce((n: number, g: any) => n + g.pairs.length, 0);
    if (!total || total > 498) throw new Error('Quantidade de caixas inválida.');
    const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f\u200B-\u200D\uFEFF]/g, '').trim().replace(/\s+/g,' ').toUpperCase();
    const entries: Parameters<Database['performBulkAddLancamentos']>[0] = [];
    const active = this.data.separadores.filter(sep => sep.ativo);
    const pendencias: Array<{nome: string; caixas: number; motivo: string}> = [];
    const base = new Map(this.getCaixasBase().map(box => [box.caixa, box]));
    for (const group of input.groups) {
      const requested = norm(group.name);
      const aliases = /^(ITALO|ITALLO)( ALVE[ZS])?$/.test(requested)
        ? ['ITALO','ITALLO','ITALO ALVEZ','ITALO ALVES','ITALLO ALVEZ','ITALLO ALVES']
        : requested === 'LUCAS CONDE' || requested === 'CONDE' ? ['CONDE','LUCAS CONDE'] : [requested];
      // Explicit administrative authorization for this historical batch only; never reactivate the collaborator.
      const authorizedInactive = (['admin_20261203_itallo_20_v1', 'admin_20261203_adicional_108_v1'].includes(input.id) && requested === 'ITALLO' || ['admin_20261204_lote_262_v1','admin_20261204_adicional_86_v1'].includes(input.id) && requested === 'DAIANE TEREZA') && group.allowInactiveExact === true;
      const exact = (authorizedInactive ? this.data.separadores : active).filter(sep => norm(sep.nome) === requested);
      const alternative = active.filter(sep => aliases.includes(norm(sep.nome)));
      const matches = authorizedInactive ? exact : exact.length ? exact : alternative.length ? alternative :
        active.filter(sep => aliases.some(alias => !alias.includes(' ') && norm(sep.nome).split(' ').includes(alias)));
      if (matches.length !== 1) {
        pendencias.push({nome:requested,caixas:group.pairs.length,motivo:matches.length ? 'Nome ambíguo' : 'Separador ativo não localizado'});
        continue;
      }
      for (const pair of group.pairs) {
        const [caixa, informedPedido, extra] = String(pair).split(':');
        const box = base.get(caixa);
        // For this explicitly submitted list, resolve missing order numbers only from the authoritative box record.
        const lookupMissing = input.id === 'admin_20261204_adicional_74_v1' && requested === 'LUCAS OLIVEIRA' && group.resolveMissingPedido === true && /^166700\d{4}$/.test(caixa) && informedPedido === '';
        const pedido = lookupMissing ? box?.pedido : informedPedido;
        if (extra !== undefined || !box || typeof pedido !== 'string' || !/^\d{9}$/.test(pedido) || box.pedido !== pedido || !Number.isSafeInteger(box.itens) || box.itens < 1) {
          pendencias.push({nome:requested,caixas:1,motivo:'Caixa/pedido não confere: '+caixa});
          continue;
        }
        entries.push({ separador_id: matches[0].id, caixa, pedido, itens: box.itens, autor: 'Importação administrativa (contingência)', autor_email: '', observacoes: 'Registro administrativo de lista informada pelo responsável.' });
      }
    }
    if (pendencias.length) console.warn('[Contingência] pendências administrativas:', JSON.stringify({pendencias, cadastro: this.data.separadores.map(s => ({nome:s.nome,ativo:s.ativo}))}));
    if (!entries.length) return {lancamentos:[],totalInserted:0,duplicatesCount:0,pendencias};
    if (input.id === 'admin_20261204_lote_262_v1') {
      const conflicts = entries.filter(e=>{const old=this.findDuplicateLancamento(e.caixa,e.pedido);return old && old.separador_id!==e.separador_id;});
      if(conflicts.length) console.warn('[Contingência] atribuições divergentes preservadas:',JSON.stringify(conflicts.map(e=>({caixa:e.caixa,pedido:e.pedido,original:this.findDuplicateLancamento(e.caixa,e.pedido)?.separador_nome,destino:this.getSeparadorById(e.separador_id)?.nome}))));
    }
    // A receipt is tied to the exact validated entries; newly resolved names can be retried safely.
    const batchId = 'admin_' + createHash('sha256').update(JSON.stringify([input.id,entries])).digest('hex').slice(0,48);
    const result = await this.bulkAddLancamentos(entries, batchId);
    console.info('[Contingência] lote administrativo:', JSON.stringify({ solicitadas: total, validas: entries.length, inseridas: result.totalInserted, duplicadas: result.duplicatesCount, pendentes: total-entries.length, replayed: result.replayed, porSeparador: Object.fromEntries([...new Set(result.lancamentos.map((l: Lancamento) => l.separador_nome))].map(nome => [nome, result.lancamentos.filter((l: Lancamento) => l.separador_nome === nome).length])) }));
    return result;
  }

  private async reconciliar474(groups:unknown){
    const expected=[{"name":"BRUNO HENRIQUE","pairs":["1666337064:545257703","1666336963:545246192","1666336920:545214324","1666336777:545092308","1666336874:545180409","1666337153:545265634","1666337170:545268949","1666337366:545279697","1666336807:545128604","1666337080:545258990","1666337102:545259928","1666337129:545263792","1666337137:545264459","1666336980:545246899","1666336998:545247790","1666337030:545254099","1666337056:545255556","1666336955:545246046","1666336939:545232314","1666336947:545245798","1666336904:545182335","1666336912:545192391","1666336815:545138034","1666337196:545269621","1666337218:545270362","1666337242:545271327","1666337285:545274436","1666337307:545275087","1666337315:545275133","1666337331:545276678","1666337358:545277266","1666336823:545143256","1666336831:545153905","1666336840:545164768","1666336858:545167196","1666336866:545177946","1666336750:545054976","1666336769:545071851","1666336785:545099648","1666336793:545101494","1666344117:545109556","1666344257:545170138","1666344389:545248400","1666344176:545127478","1666344311:545223382","1666344346:545236775","1666344192:545133181","1666344265:545171603","1666344087:545108928","1666344400:545253748","1666344338:545225365","1666344273:545176097","1666344141:545127315","1666344354:545237960","1666344508:545269253","1666344427:545257285","1666344443:545259936","1666344370:545247771","1666344290:545199820","1666344486:545267042","1666350230:545145102","1666350427:545239080","1666350460:545253657","1666350508:545256216","1666350370:545201336","1666350443:545250841","1667064746:545207771","1667064789:545269168","1667064754:545210711","1667064762:545220008","1667064797:545287961","1667064770:545263844","1666352047:545111958","1666351873:545052515","1666351970:545082168","1666352462:545274264","1666352098:545159802"]},{"name":"DAIANE TEREZA","pairs":["1665930942:545218961","1665930829:545119138","1665930802:545115574","1665930713:545075105","1665930608:545061739","1665930896:545130816","1665930853:545127111","1665930497:545052855","1665930764:545103171","1665930624:545062343","1665930748:545095601","1665930900:545132458","1665930560:545057829","1665930675:545066648","1665930926:545136029","1666344397:545249471","1666343986:545054548","1666344001:545055040","1666344230:545152025","1666344281:545183661","1666344532:545273279","1666344125:545120052","1666344060:545074581","1666344028:545059029","1666344320:545224037","1666344303:545207148","1666344214:545151884","1666344540:545274100","1666344362:545239493","1666344516:545269784","1666344435:545259534","1666344460:545265586","1666344044:545060792","1666344559:545274532","1666344419:545253970","1667006398:545483130","1667006371:545483046","1667006355:545482790","1667006339:545477941","1667006312:545477939","1667006290:","1667006274:","1667006258:","1667006240:","1667006231:","1667006215:","1667006193:","1667006185:","1667006177:","1667006169:","1667006150:","1667006142:","1667006134:","1667006126:","1667006118:","1667006100:","1667006096:","1667006088:","1667006070:","1667006061:","1667006053:","1667006045:","1667006037:","1667006029:","1667006010:","1667006002:","1667005995:","1667005987:","1667005979:","1667005960:","1667005952:","1667005944:","1667005936:","1667005928:","1667005910:"]},{"name":"EDUARDO","pairs":["1666342360:545245377","1666342173:545184813","1666342491:545272043","1666342335:545242458","1666342122:545183860","1666342084:545165094","1666342262:545216460","1666342505:545274694","1666342092:545167337","1666342017:545131503","1666342459:545259615","1666342009:545130352","1666341967:545060328","1666342106:545177573","1666342190:545196546","1666342475:545265040","1666342203:545203660","1666342513:545276485","1666342050:545155975","1666341983:545097299","1666348295:545084548","1666348562:545198641","1666348775:545278691","1666348449:545147761","1666348350:545128891","1666348406:545139692","1666348325:545096945","1666348678:545261819","1666348686:545269946","1666348511:545175445","1666348244:545052454","1666348422:545142125","1666348333:545110523","1666348759:545277603","1666348716:545272540"]},{"name":"GABRIEL BORGES","pairs":["1666342440:545259029","1666342386:545251876","1666342327:545241681","1666342181:545186715","1666342076:545159151","1666342220:545213260","1666342300:545225651","1666342319:545241552","1666342033:545147192","1666342483:545268864","1666342424:545257915","1666341959:545057638","1666341975:545067337","1666342114:545183222","1666342467:545261432","1666342394:545257401","1666342211:545209689","1666342041:545147558","1666342025:545138239","1666341991:545115610","1665930810:545115701","1665930535:545055253","1665930799:545112107","1665930888:545129607","1665930659:545065949","1665930918:545134439","1665930845:545125766","1665930705:545073508","1665930934:545136338","1665930500:545054695","1665930837:545122505","1665930870:545127998","1665930489:545050956","1665930578:545061427","1665930861:545127154","1666346012:545164948","1666346179:545238009","1666345768:545075767","1666346055:545197596","1666346411:545276176","1666346357:545267497","1666346292:545255967","1666345962:545160316","1666346020:545172587","1666346233:545249120","1666346438:545277604","1666346373:545272089","1666346390:545275301","1666346128:545217771","1666345873:545141002","1666345920:545159045","1666346322:545259898","1666346454:545278536","1666346217:545247365","1666345750:545066276","1666350249:545153430","1666350559:545272842","1666350451:545252583","1666350176:545086814","1666350435:545249538","1666350362:545199068","1666352489:545277527","1666352330:545244981","1666352497:545278140","1666352063:545151212","1666352080:545157818","1666352284:545233999"]},{"name":"GABRIEL SOUZA","pairs":["1666350532:545269263","1666350494:545255468","1666350346:545180661","1666350478:545255108","1666350419:545232490"]},{"name":"GUSTAVO","pairs":["1665928956:545053124","1665928930:545050310","1665929200:545116373","1665929030:545066604","1665929162:545101977","1665929260:545132825","1665929227:545120255","1665929324:545136426","1665929340:545139331","1665929081:545079376","1665929090:545094385","1665929014:545063777","1665929197:545115729","1665929308:545135422","1665929243:545128188","1665929251:545131939","1665929278:545133438","1665929375:545192130","1665928921:545049825","1665928948:545050758","1665928972:545053186","1665929006:545055037","1665929022:545066144","1665929057:545068053","1665929170:545114117","1665929189:545115150","1665929219:545117406","1665929235:545126778","1665929359:545142575","1665929111:545094872","1665929120:545095490","1665929294:545134410","1666346306:545256949","1666346187:545245353","1666346063:545207857","1666345733:545056150","1666346420:545277115","1666346349:545267444","1666346098:545214139","1666345881:545155988","1666346330:545266959","1666346268:545249232","1666346365:545270011","1666346462:545278891","1666346284:545252555","1666346209:545246992","1666345814:545078892","1666346314:545258940","1666345890:545158080","1666346403:545275964","1666346047:545175317","1666345857:545089460","1666348660:545261058","1666348635:545258430","1666348465:545162199","1666348392:545131162","1666348341:545111664","1666348260:545052523","1666348473:545166850","1666348724:545274253","1666348481:545174099","1666348538:545177747","1666348708:545272175","1666350354:545198616","1666350320:545176111","1666350389:545201593","1666350575:545279180","1666350141:545057108","1666350311:545165662","1666350281:545154258","1666350133:545049577","1666350567:545277153","1666350540:545269418","1666350214:545144244"]},{"name":"LEONARDO ROCHA","pairs":["1665924969:545138088","1665924799:545100248","1665924578:545054125","1665924659:545059406","1665924764:545085610","1665924446:545049223","1665924462:545049563","1665924748:545080242","1665924756:545084585","1665924802:545100591","1665924810:545100771","1665924829:545101117","1665924837:545101963","1665924845:545110276","1665924780:545095627","1665924691:545068944","1665924551:545052982","1665924497:545050007","1665924500:545050380","1665924977:545179357","1665924527:545052150","1665924594:545057531","1665924616:545057641","1665924632:545058713","1665924861:545116763","1665924870:545118742","1665924888:545120320","1665924896:545123984","1665924918:545132104","1665924942:545134304","1665924950:545134530","1665924640:545059344","1665924667:545062198","1665924675:545062372","1665924683:545064021","1665924730:545073623","1665924713:545072898","1665924705:545071473","1665924772:545091149","1665924853:545110687","1666348627:545255478","1666348570:545204136","1666348589:545247922","1666348597:545250707","1666348600:545250894","1666348309:545091375","1666348317:545092049","1666348554:545183226","1666348694:545270812","1666348643:545258844","1666348651:545258987","1666348619:545251022","1666348457:545159611"]},{"name":"LUCAS CONDE","pairs":["1666330736:545238649","1666330094:545050169","1666330191:545147901","1666330825:545249266","1666330884:545256968","1666331007:545276634","1666330752:545241170","1666330396:545165630","1666330442:545179318","1666330515:545197874","1666330698:545235852","1666330558:545209327","1666330574:545211350","1666330205:545152949","1666330973:545267026","1666330248:545160365","1666330108:545089691","1666330116:545101606","1666330132:545122842","1666330140:545124326","1665927976:545110726","1665927852:545061058","1665927860:545061762","1665928158:545164664","1665927941:545095308","1665927780:545053569","1665928000:545117905","1665928166:545173771","1665928174:545176561","1665927828:545058442","1665927836:545058592","1665928115:545134722","1665928123:545137684","1665928026:545122369","1665927801:545054710","1665927763:545049694","1665928042:545123741","1665927895:545083582","1665927917:545085791","1665927747:545049206","1665927879:545061863","1665928131:545141119","1665928140:545164298","1665928069:545126709","1665928077:545131387","1665928018:545119631","1665927887:545075897","1665927950:545099470","1665927968:545101707","1665927810:545054738","1665927933:545086239","1665927844:545059387","1665927755:545049646","1665927771:545052857","1665927798:545053599","1665927984:545114743","1665928034:545122949","1665928050:545124228","1665928085:545131397","1665928093:545131497","1666351903:545054066","1666351954:545058402","1666352470:545274824","1666352314:545238785","1666351881:545052517","1666352233:545195066"]},{"name":"LUCAS OLIVEIRA","pairs":["1666350222:545144355","1666350192:545142735","1666350397:545212074","1666350290:545154293","1666350168:545078908","1666350150:545063193","1666350516:545260102","1666350206:545143564","1666350400:545221203","1666350524:545266145","1666350184:545142733","1666350303:545165165","1667001639:","1667001485:","1667001752:","1667001566:","1667001604:","1667001744:","1667001620:","1667001590:","1667001531:","1667001647:"]}];
    if(JSON.stringify(groups)!==JSON.stringify(expected))throw new Error('Lista atualizada divergente.');
    return this.runLancamentosWrite(async()=>{
      const normalize=(name:string)=>name.trim().toUpperCase()==='CONDE'?'LUCAS CONDE':name.trim().toUpperCase();
      const missing:string[]=[],conflicts:string[]=[];
      let matched=0;
      for(const group of expected)for(const pair of group.pairs){
        const [caixa,pedido]=pair.split(':');
        const hits=this.data.lancamentos.filter(row=>row.caixa===caixa);
        if(!hits.length){missing.push(caixa);continue;}
        if(hits.length!==1||normalize(hits[0].separador_nome)!==group.name||(pedido&&hits[0].pedido!==pedido)||getSaoPauloDateStr(Date.parse(hits[0].data))!=='2026-12-04'){conflicts.push(caixa);continue;}
        matched++;
      }
      console.info('[Contingência] conferência 474:',JSON.stringify({solicitadas:474,confirmadas:matched,ausentes:missing,conflitos:conflicts}));
      // No destructive change if the replacement list is not completely accounted for.
      if(missing.length||conflicts.length)throw new Error('Lista atualizada contém divergências; retirada não aplicada.');
      const operators=this.data.separadores.filter(s=>s.nome.trim().toUpperCase()==='LUCAS OLIVEIRA');
      if(operators.length!==1)throw new Error('Cadastro Lucas Oliveira divergente.');
      const saved=await retirarLucasProvisorios11(operators[0].id,this.data.lancamentos);
      const ids=new Set(saved.rows.map(row=>row.id));
      this.data.lancamentos=this.data.lancamentos.filter(row=>!ids.has(row.id));
      this.pendingLancamentosCount=Math.max(0,this.pendingLancamentosCount-saved.changed);
      this.firebaseMirrorConfirmedCount=0;
      this.persist();
      await saveLancamentosToUpstash(this.data.lancamentos);
      console.info('[Contingência] lista 474 reconciliada:',JSON.stringify({solicitadas:474,confirmadas:matched,retiradas:saved.changed,retiradasConfirmadas:saved.rows.length,replayed:saved.replayed,materiaisRetirados:0}));
      return saved;
    });
  }

  private async registrarAdicional57(inputRows: unknown) {
    const expected=[{"caixa":"1666351873","pedido":"545052515","name":"BRUNO HENRIQUE"},{"caixa":"1666351881","pedido":"545052517","name":"LUCAS CONDE"},{"caixa":"1666351903","pedido":"545054066","name":"LUCAS CONDE"},{"caixa":"1666351954","pedido":"545058402","name":"LUCAS CONDE"},{"caixa":"1666351970","pedido":"545082168","name":"BRUNO HENRIQUE"},{"caixa":"1666352047","pedido":"545111958","name":"BRUNO HENRIQUE"},{"caixa":"1666352098","pedido":"545159802","name":"BRUNO HENRIQUE"},{"caixa":"1666352233","pedido":"545195066","name":"LUCAS CONDE"},{"caixa":"1666352314","pedido":"545238785","name":"LUCAS CONDE"},{"caixa":"1666352462","pedido":"545274264","name":"BRUNO HENRIQUE"},{"caixa":"1666352470","pedido":"545274824","name":"LUCAS CONDE"},{"caixa":"1667005910","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005928","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005936","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005944","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005952","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005960","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005979","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005987","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005995","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006002","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006010","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006029","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006037","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006045","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006053","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006061","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006070","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006088","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006096","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006100","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006118","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006126","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006134","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006142","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006150","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006169","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006177","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006185","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006193","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006215","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006231","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006240","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006258","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006274","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006290","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006312","pedido":"545477939","name":"DAIANE TEREZA"},{"caixa":"1667006339","pedido":"545477941","name":"DAIANE TEREZA"},{"caixa":"1667006355","pedido":"545482790","name":"DAIANE TEREZA"},{"caixa":"1667006371","pedido":"545483046","name":"DAIANE TEREZA"},{"caixa":"1667006398","pedido":"545483130","name":"DAIANE TEREZA"},{"caixa":"1667064746","pedido":"545207771","name":"BRUNO HENRIQUE"},{"caixa":"1667064754","pedido":"545210711","name":"BRUNO HENRIQUE"},{"caixa":"1667064762","pedido":"545220008","name":"BRUNO HENRIQUE"},{"caixa":"1667064770","pedido":"545263844","name":"BRUNO HENRIQUE"},{"caixa":"1667064789","pedido":"545269168","name":"BRUNO HENRIQUE"},{"caixa":"1667064797","pedido":"545287961","name":"BRUNO HENRIQUE"}];
    if(!Array.isArray(inputRows)||JSON.stringify(inputRows)!==JSON.stringify(expected)) throw new Error('Lista administrativa divergente.');
    return this.runLancamentosWrite(async()=>{
      const names=['BRUNO HENRIQUE','DAIANE TEREZA','LUCAS CONDE'];
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>(name==='DAIANE TEREZA'||s.ativo)&&(name==='LUCAS CONDE'?['CONDE','LUCAS CONDE'].includes(s.nome.trim().toUpperCase()):s.nome.trim().toUpperCase()===name));
        if(matches.length!==1) throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity('administrative-57', {rows:expected,operators:names.map(n=>operators.get(n)!.id)}, 'admin_20261204_adicional_57_v1');
      const prior=await readContingencia(identity);
      if(prior){
        this.aplicarContingencia(prior);
        await this.publishConfirmedLancamentos(prior.rows,prior.tempos,true);
        console.info('[Contingência] adicional 57:',JSON.stringify({solicitadas:57,inseridas:0,confirmadas:prior.rows.length,provisorias:prior.rows.filter(r=>r.pedidoPendente).length,replayed:true}));
        return prior.response;
      }
      const now=new Date().toISOString();
      const rows:Lancamento[]=[];
      const rejectedDuplicates:Array<{caixa:string;pedido:string;motivo:string}>=[];
      const conflicts:string[]=[];
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=await this.findCaixaByCode(entry.caixa);
        if(box && (box.caixa!==entry.caixa || (entry.pedido && box.pedido!==entry.pedido))){conflicts.push(entry.caixa);continue;}
        const valid=Boolean(box&&/^\d{9}$/.test(box.pedido)&&Number.isSafeInteger(box.itens)&&box.itens>0);
        const pedido=valid?box!.pedido:entry.pedido;
        const existing=this.findDuplicateLancamento(entry.caixa,pedido);
        if(existing || rows.some(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,pedido)||areCodesMatching(r.caixa,pedido)||areCodesMatching(r.pedido,entry.caixa))){
          rejectedDuplicates.push({caixa:entry.caixa,pedido,motivo:'Registro original mantido.'});continue;
        }
        rows.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':pedido?'Provisório: número do pedido informado; aguardando confirmação da base e materiais.':'Provisório: aguardando número do pedido e materiais.',createdAt:now});
      }
      const response={lancamentos:rows,totalInserted:rows.length,duplicatesCount:rejectedDuplicates.length,rejectedDuplicates,conflicts};
      const saved=await commitContingencia(identity,rows,response,[]);
      this.pendingLancamentosCount+=saved.rows.length;
      await this.publishConfirmedLancamentos(saved.rows,[],true);
      console.info('[Contingência] adicional 57:',JSON.stringify({solicitadas:57,inseridas:saved.rows.length,confirmadas:saved.rows.length,duplicadas:rejectedDuplicates.length,conflitos:conflicts,provisorias:saved.rows.filter(r=>r.pedidoPendente).length,itens:saved.rows.reduce((n,r)=>n+r.itens,0),porSeparador:Object.fromEntries(names.map(name=>[name,saved.rows.filter(r=>r.separador_id===operators.get(name)!.id).length])),replayed:false}));
      return saved.response;
    });
  }

  private async registrarAdicional63(inputRows: unknown) {
    const expected=[{"caixa":"1666351873","pedido":"545052515","name":"BRUNO HENRIQUE"},{"caixa":"1666351881","pedido":"545052517","name":"LUCAS CONDE"},{"caixa":"1666351903","pedido":"545054066","name":"LUCAS CONDE"},{"caixa":"1666351954","pedido":"545058402","name":"LUCAS CONDE"},{"caixa":"1666351970","pedido":"545082168","name":"BRUNO HENRIQUE"},{"caixa":"1666352047","pedido":"545111958","name":"BRUNO HENRIQUE"},{"caixa":"1666352063","pedido":"545151212","name":"GABRIEL BORGES"},{"caixa":"1666352080","pedido":"545157818","name":"GABRIEL BORGES"},{"caixa":"1666352098","pedido":"545159802","name":"BRUNO HENRIQUE"},{"caixa":"1666352233","pedido":"545195066","name":"LUCAS CONDE"},{"caixa":"1666352284","pedido":"545233999","name":"GABRIEL BORGES"},{"caixa":"1666352314","pedido":"545238785","name":"LUCAS CONDE"},{"caixa":"1666352330","pedido":"545244981","name":"GABRIEL BORGES"},{"caixa":"1666352462","pedido":"545274264","name":"BRUNO HENRIQUE"},{"caixa":"1666352470","pedido":"545274824","name":"LUCAS CONDE"},{"caixa":"1666352489","pedido":"545277527","name":"GABRIEL BORGES"},{"caixa":"1666352497","pedido":"545278140","name":"GABRIEL BORGES"},{"caixa":"1667005910","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005928","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005936","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005944","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005952","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005960","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005979","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005987","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667005995","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006002","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006010","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006029","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006037","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006045","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006053","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006061","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006070","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006088","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006096","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006100","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006118","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006126","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006134","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006142","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006150","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006169","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006177","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006185","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006193","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006215","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006231","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006240","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006258","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006274","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006290","pedido":"","name":"DAIANE TEREZA"},{"caixa":"1667006312","pedido":"545477939","name":"DAIANE TEREZA"},{"caixa":"1667006339","pedido":"545477941","name":"DAIANE TEREZA"},{"caixa":"1667006355","pedido":"545482790","name":"DAIANE TEREZA"},{"caixa":"1667006371","pedido":"545483046","name":"DAIANE TEREZA"},{"caixa":"1667006398","pedido":"545483130","name":"DAIANE TEREZA"},{"caixa":"1667064746","pedido":"545207771","name":"BRUNO HENRIQUE"},{"caixa":"1667064754","pedido":"545210711","name":"BRUNO HENRIQUE"},{"caixa":"1667064762","pedido":"545220008","name":"BRUNO HENRIQUE"},{"caixa":"1667064770","pedido":"545263844","name":"BRUNO HENRIQUE"},{"caixa":"1667064789","pedido":"545269168","name":"BRUNO HENRIQUE"},{"caixa":"1667064797","pedido":"545287961","name":"BRUNO HENRIQUE"}];
    if(!Array.isArray(inputRows)||JSON.stringify(inputRows)!==JSON.stringify(expected)) throw new Error('Lista administrativa divergente.');
    return this.runLancamentosWrite(async()=>{
      const names=['BRUNO HENRIQUE','DAIANE TEREZA','LUCAS CONDE','GABRIEL BORGES'];
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>(name==='DAIANE TEREZA'||s.ativo)&&(name==='LUCAS CONDE'?['CONDE','LUCAS CONDE'].includes(s.nome.trim().toUpperCase()):s.nome.trim().toUpperCase()===name));
        if(matches.length!==1) throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity('administrative-63', {rows:expected,operators:names.map(n=>operators.get(n)!.id)}, 'admin_20261204_adicional_63_v1');
      const prior=await readContingencia(identity);
      if(prior){
        this.aplicarContingencia(prior);
        await this.publishConfirmedLancamentos(prior.rows,prior.tempos,true);
        console.info('[Contingência] adicional 63:',JSON.stringify({solicitadas:63,inseridas:0,confirmadas:prior.rows.length,provisorias:prior.rows.filter(r=>r.pedidoPendente).length,replayed:true}));
        return prior.response;
      }
      const now=new Date().toISOString();
      const rows:Lancamento[]=[];
      const rejectedDuplicates:Array<{caixa:string;pedido:string;motivo:string}>=[];
      const conflicts:string[]=[];
      // Use the recovered base exclusively: remote reads exhausted the daily quota.
      const base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=base.get(entry.caixa);
        if(box && (box.caixa!==entry.caixa || (entry.pedido && box.pedido!==entry.pedido))){conflicts.push(entry.caixa);continue;}
        const valid=Boolean(box&&/^\d{9}$/.test(box.pedido)&&Number.isSafeInteger(box.itens)&&box.itens>0);
        const pedido=valid?box!.pedido:entry.pedido;
        const existing=this.findDuplicateLancamento(entry.caixa,pedido);
        if(existing || rows.some(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,pedido)||areCodesMatching(r.caixa,pedido)||areCodesMatching(r.pedido,entry.caixa))){
          rejectedDuplicates.push({caixa:entry.caixa,pedido,motivo:'Registro original mantido.'});continue;
        }
        rows.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':pedido?'Provisório: número do pedido informado; aguardando confirmação da base e materiais.':'Provisório: aguardando número do pedido e materiais.',createdAt:now});
      }
      const response={lancamentos:rows,totalInserted:rows.length,duplicatesCount:rejectedDuplicates.length,rejectedDuplicates,conflicts};
      const saved=await commitContingencia(identity,rows,response,[]);
      this.pendingLancamentosCount+=saved.rows.length;
      await this.publishConfirmedLancamentos(saved.rows,[],true);
      console.info('[Contingência] adicional 63:',JSON.stringify({solicitadas:63,inseridas:saved.rows.length,confirmadas:saved.rows.length,duplicadas:rejectedDuplicates.length,conflitos:conflicts,provisorias:saved.rows.filter(r=>r.pedidoPendente).length,itens:saved.rows.reduce((n,r)=>n+r.itens,0),porSeparador:Object.fromEntries(names.map(name=>[name,saved.rows.filter(r=>r.separador_id===operators.get(name)!.id).length])),replayed:false}));
      return saved.response;
    });
  }

  private async registrarAdicional53(inputRows: unknown) {
    const expected=[{"caixa":"1666351890","pedido":"545052867","name":"EDUARDO"},{"caixa":"1666351938","pedido":"545057908","name":"GUSTAVO"},{"caixa":"1666352012","pedido":"545105087","name":"EDUARDO"},{"caixa":"1666352136","pedido":"545162524","name":"GUSTAVO"},{"caixa":"1666352144","pedido":"545169306","name":"GUSTAVO"},{"caixa":"1666352195","pedido":"545194726","name":"EDUARDO"},{"caixa":"1666352241","pedido":"545195950","name":"EDUARDO"},{"caixa":"1666352250","pedido":"545209997","name":"EDUARDO"},{"caixa":"1666352268","pedido":"545211388","name":"GUSTAVO"},{"caixa":"1666352365","pedido":"545252351","name":"GUSTAVO"},{"caixa":"1666352403","pedido":"545258001","name":"GUSTAVO"},{"caixa":"1666352420","pedido":"545259616","name":"EDUARDO"},{"caixa":"1666352446","pedido":"545268513","name":"EDUARDO"},{"caixa":"1667014935","pedido":"","name":"HENRIQUE"},{"caixa":"1667014960","pedido":"","name":"HENRIQUE"},{"caixa":"1667014986","pedido":"","name":"HENRIQUE"},{"caixa":"1667015010","pedido":"","name":"HENRIQUE"},{"caixa":"1667015036","pedido":"","name":"HENRIQUE"},{"caixa":"1667015052","pedido":"","name":"HENRIQUE"},{"caixa":"1667015060","pedido":"","name":"HENRIQUE"},{"caixa":"1667015087","pedido":"","name":"HENRIQUE"},{"caixa":"1667015095","pedido":"","name":"HENRIQUE"},{"caixa":"1667015109","pedido":"","name":"HENRIQUE"},{"caixa":"1667015125","pedido":"","name":"HENRIQUE"},{"caixa":"1667015133","pedido":"","name":"HENRIQUE"},{"caixa":"1667015141","pedido":"","name":"HENRIQUE"},{"caixa":"1667015168","pedido":"","name":"HENRIQUE"},{"caixa":"1667015184","pedido":"","name":"HENRIQUE"},{"caixa":"1667015206","pedido":"","name":"HENRIQUE"},{"caixa":"1667015214","pedido":"","name":"HENRIQUE"},{"caixa":"1667015230","pedido":"","name":"HENRIQUE"},{"caixa":"1667015249","pedido":"","name":"HENRIQUE"},{"caixa":"1667015257","pedido":"","name":"HENRIQUE"},{"caixa":"1667015265","pedido":"","name":"HENRIQUE"},{"caixa":"1667015273","pedido":"","name":"HENRIQUE"},{"caixa":"1667015281","pedido":"","name":"HENRIQUE"},{"caixa":"1667015290","pedido":"","name":"HENRIQUE"},{"caixa":"1667015303","pedido":"","name":"HENRIQUE"},{"caixa":"1667015320","pedido":"","name":"HENRIQUE"},{"caixa":"1667015338","pedido":"","name":"HENRIQUE"},{"caixa":"1667015354","pedido":"","name":"HENRIQUE"},{"caixa":"1667015362","pedido":"","name":"HENRIQUE"},{"caixa":"1667015397","pedido":"","name":"HENRIQUE"},{"caixa":"1667015400","pedido":"","name":"HENRIQUE"},{"caixa":"1667015427","pedido":"","name":"HENRIQUE"},{"caixa":"1667015435","pedido":"","name":"HENRIQUE"},{"caixa":"1667015451","pedido":"","name":"HENRIQUE"},{"caixa":"1667015486","pedido":"","name":"HENRIQUE"},{"caixa":"1667015508","pedido":"","name":"HENRIQUE"},{"caixa":"1667015524","pedido":"","name":"HENRIQUE"},{"caixa":"1667015540","pedido":"","name":"HENRIQUE"},{"caixa":"1667015567","pedido":"545479082","name":"HENRIQUE"},{"caixa":"1667015591","pedido":"545483179","name":"HENRIQUE"}];
    if(!Array.isArray(inputRows)||JSON.stringify(inputRows)!==JSON.stringify(expected)) throw new Error('Lista administrativa divergente.');
    return this.runLancamentosWrite(async()=>{
      const names=['EDUARDO','GUSTAVO','HENRIQUE'];
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>s.ativo&&s.nome.trim().toUpperCase()===name);
        if(matches.length!==1) throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity('administrative-53', {rows:expected,operators:names.map(n=>operators.get(n)!.id)}, 'admin_20261204_adicional_53_v1');
      const prior=await readContingencia(identity);
      if(prior){
        this.aplicarContingencia(prior);
        await this.publishConfirmedLancamentos(prior.rows,prior.tempos,true);
        console.info('[Contingência] adicional 53:',JSON.stringify({solicitadas:53,inseridas:0,confirmadas:prior.rows.length,provisorias:prior.rows.filter(r=>r.pedidoPendente).length,replayed:true}));
        return prior.response;
      }
      const now=new Date().toISOString();
      const rows:Lancamento[]=[];
      const rejectedDuplicates:Array<{caixa:string;pedido:string;motivo:string}>=[];
      const conflicts:string[]=[];
      // Use the recovered base exclusively: remote reads exhausted the daily quota.
      const base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=base.get(entry.caixa);
        if(box && (box.caixa!==entry.caixa || (entry.pedido && box.pedido!==entry.pedido))){conflicts.push(entry.caixa);continue;}
        const valid=Boolean(box&&/^\d{9}$/.test(box.pedido)&&Number.isSafeInteger(box.itens)&&box.itens>0);
        const pedido=valid?box!.pedido:entry.pedido;
        const existing=this.findDuplicateLancamento(entry.caixa,pedido);
        if(existing || rows.some(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,pedido)||areCodesMatching(r.caixa,pedido)||areCodesMatching(r.pedido,entry.caixa))){
          rejectedDuplicates.push({caixa:entry.caixa,pedido,motivo:'Registro original mantido.'});continue;
        }
        rows.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':pedido?'Provisório: número do pedido informado; aguardando confirmação da base e materiais.':'Provisório: aguardando número do pedido e materiais.',createdAt:now});
      }
      const response={lancamentos:rows,totalInserted:rows.length,duplicatesCount:rejectedDuplicates.length,rejectedDuplicates,conflicts};
      const saved=await commitContingencia(identity,rows,response,[]);
      this.pendingLancamentosCount+=saved.rows.length;
      await this.publishConfirmedLancamentos(saved.rows,[],true);
      console.info('[Contingência] adicional 53:',JSON.stringify({solicitadas:53,inseridas:saved.rows.length,confirmadas:saved.rows.length,duplicadas:rejectedDuplicates.length,conflitos:conflicts,provisorias:saved.rows.filter(r=>r.pedidoPendente).length,itens:saved.rows.reduce((n,r)=>n+r.itens,0),porSeparador:Object.fromEntries(names.map(name=>[name,saved.rows.filter(r=>r.separador_id===operators.get(name)!.id).length])),replayed:false}));
      return saved.response;
    });
  }

  private async registrarLista479(additional=false){
    const expected=additional?picking0712AdditionalRows:picking0712PreviousRows;
    const label=additional?'64 adicionais':'479';
    const batchRoot=additional?'admin_20261207_adicional_64_v1':'admin_20261207_lista_479_v1';
    return this.runLancamentosWrite(async()=>{
      const names=[...new Set(expected.map(row=>row.name))];
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>normalizePickingName(s.nome)===name);
        if(matches.length!==1)throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity(additional?'administrative-64':'administrative-479',{rows:expected,operators:names.map(n=>operators.get(n)!.id)},batchRoot);
      const prior=await readContingencia(identity);
      if(prior){this.aplicarContingencia(prior);console.info('[Contingência] lista '+label+' já confirmada:',JSON.stringify({novas:prior.rows.length,replayed:true}));return prior.response;}
      const now=new Date().toISOString();
      if(getSaoPauloDateStr(Date.parse(now))!==picking0712Day)throw new Error('Data do lote 07/12 divergente; não será criado em outro dia.');
      const base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      const additions:Lancamento[]=[],existing:string[]=[],conflicts:Array<{caixa:string;motivo:string}>=[];
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=base.get(entry.caixa);
        if(box&&box.pedido!==entry.pedido){conflicts.push({caixa:entry.caixa,motivo:'Pedido divergente na Base Geral'});continue;}
        const hits=this.data.lancamentos.filter(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,entry.pedido)||areCodesMatching(r.caixa,entry.pedido)||areCodesMatching(r.pedido,entry.caixa));
        if(hits.length){
          if(hits.length===1&&hits[0].caixa===entry.caixa&&hits[0].pedido===entry.pedido&&hits[0].separador_id===sep.id&&getSaoPauloDateStr(Date.parse(hits[0].data))===picking0712Day){existing.push(entry.caixa);continue;}
          conflicts.push({caixa:entry.caixa,motivo:'Lançamento existente divergente'});continue;
        }
        if(this.findDuplicateLancamento(entry.caixa,entry.pedido)){conflicts.push({caixa:entry.caixa,motivo:'Identificação já utilizada'});continue;}
        const valid=Boolean(box&&Number.isSafeInteger(box.itens)&&box.itens>0);
        additions.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido:entry.pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':'Provisório: número do pedido informado; aguardando confirmação dos materiais.',createdAt:now});
      }
      const all=new Set(picking0712Rows.map(r=>r.caixa));
      const daily=this.data.lancamentos.filter(r=>getSaoPauloDateStr(Date.parse(r.data))===picking0712Day);
      console.info('[Contingência] conferência '+label+':',JSON.stringify({anteriores:daily.length,existentes:existing.length,novas:additions.length,conflitos:conflicts,foraDaLista:daily.filter(r=>!all.has(r.caixa)).length}));
      if(conflicts.length||existing.length+additions.length!==expected.length)throw new Error('Conciliação '+label+' divergente; nenhuma alteração aplicada.');
      
      // Keep the existing journal size and alias safeguards. Preflight the entire
      // list before saving, then commit independent, deterministic sub-lots.
      // A restart recovers committed receipts and skips already registered rows.
      const committed:Lancamento[]=[];
      try {
        const missingByCaixa=new Map(additions.map(row=>[row.caixa,row]));
        for(let offset=0;offset<expected.length;offset+=(additional?32:50)){
          const batch=expected.slice(offset,offset+(additional?32:50)).map(entry=>missingByCaixa.get(entry.caixa)).filter((row):row is Lancamento=>Boolean(row));
          if(!batch.length)continue;
          const batchIdentity=confirmationIdentity(additional?'administrative-64-part':'administrative-479-part',{rows:batch.map(row=>({caixa:row.caixa,pedido:row.pedido,separador_id:row.separador_id})),day:picking0712Day},batchRoot+'_part_'+offset+'_'+createHash('sha256').update(batch.map(row=>row.caixa).join(',')).digest('hex').slice(0,16));
          const priorBatch=await readContingencia(batchIdentity);
          const saved=priorBatch??await commitContingencia(batchIdentity,batch,{lancamentos:batch,totalInserted:batch.length,duplicatesCount:0},[]);
          this.aplicarContingencia(saved);
          this.pendingLancamentosCount+=saved.rows.length;
          committed.push(...saved.rows);
          console.info('[Contingência] lista '+label+' parcial:',JSON.stringify({offset,confirmadas:saved.rows.length,acumuladas:committed.length,jaExistentes:existing.length}));
        }
      } finally {
        if(committed.length)await this.publishConfirmedLancamentos(committed,[],true);
      }
      if(committed.length+existing.length!==expected.length)throw new Error('Conciliação '+label+' incompleta; recibos confirmados preservados para retomada.');
      console.info('[Contingência] lista '+label+' confirmada:',JSON.stringify({solicitadas:expected.length,novas:additions.length,jaExistentes:existing.length,provisorias:additions.filter(r=>r.pedidoPendente).length,materiaisIndividuais:additions.reduce((n,r)=>n+r.itens,0),totalDia:this.data.lancamentos.filter(r=>getSaoPauloDateStr(Date.parse(r.data))===picking0712Day).length}));
      return {lancamentos:committed,totalInserted:committed.length,duplicatesCount:existing.length};
    });
  }

  private async registrarAdicional24(){
    const expected=[{"caixa":"1667032526","pedido":"545370654","name":"EDUARDO"},{"caixa":"1667032518","pedido":"545369870","name":"EDUARDO"},{"caixa":"1667032500","pedido":"545354372","name":"EDUARDO"},{"caixa":"1667032496","pedido":"545353957","name":"EDUARDO"},{"caixa":"1667032488","pedido":"545353122","name":"EDUARDO"},{"caixa":"1667032470","pedido":"545340742","name":"EDUARDO"},{"caixa":"1667032461","pedido":"545330608","name":"EDUARDO"},{"caixa":"1667032771","pedido":"545461947","name":"LEONARDO ROCHA"},{"caixa":"1667032755","pedido":"545456857","name":"LEONARDO ROCHA"},{"caixa":"1667032739","pedido":"545456771","name":"LEONARDO ROCHA"},{"caixa":"1667032712","pedido":"545456496","name":"LEONARDO ROCHA"},{"caixa":"1667032704","pedido":"545447176","name":"LEONARDO ROCHA"},{"caixa":"1667032682","pedido":"545446168","name":"LEONARDO ROCHA"},{"caixa":"1667032666","pedido":"545439559","name":"LEONARDO ROCHA"},{"caixa":"1667032640","pedido":"545432521","name":"LEONARDO ROCHA"},{"caixa":"1667032615","pedido":"545428908","name":"LEONARDO ROCHA"},{"caixa":"1667032607","pedido":"545421291","name":"LEONARDO ROCHA"},{"caixa":"1667032593","pedido":"545417121","name":"LEONARDO ROCHA"},{"caixa":"1667032585","pedido":"545390749","name":"LEONARDO ROCHA"},{"caixa":"1667032577","pedido":"545383540","name":"LEONARDO ROCHA"},{"caixa":"1667032569","pedido":"545373900","name":"LEONARDO ROCHA"},{"caixa":"1667032550","pedido":"545373111","name":"LEONARDO ROCHA"},{"caixa":"1667032542","pedido":"545372324","name":"LEONARDO ROCHA"},{"caixa":"1667032534","pedido":"545372122","name":"LEONARDO ROCHA"}];
    const previousCaixas=new Set(["1666337064","1666336963","1666336920","1666336777","1666336874","1666337153","1666337170","1666337366","1666336807","1666337080","1666337102","1666337129","1666337137","1666336980","1666336998","1666337030","1666337056","1666336955","1666336939","1666336947","1666336904","1666336912","1666336815","1666337196","1666337218","1666337242","1666337285","1666337307","1666337315","1666337331","1666337358","1666336823","1666336831","1666336840","1666336858","1666336866","1666336750","1666336769","1666336785","1666336793","1666344117","1666344257","1666344389","1666344176","1666344311","1666344346","1666344192","1666344265","1666344087","1666344400","1666344338","1666344273","1666344141","1666344354","1666344508","1666344427","1666344443","1666344370","1666344290","1666344486","1666350230","1666350427","1666350460","1666350508","1666350370","1666350443","1667064746","1667064789","1667064754","1667064762","1667064797","1667064770","1666352047","1666351873","1666351970","1666352462","1666352098","1665930942","1665930829","1665930802","1665930713","1665930608","1665930896","1665930853","1665930497","1665930764","1665930624","1665930748","1665930900","1665930560","1665930675","1665930926","1666344397","1666343986","1666344001","1666344230","1666344281","1666344532","1666344125","1666344060","1666344028","1666344320","1666344303","1666344214","1666344540","1666344362","1666344516","1666344435","1666344460","1666344044","1666344559","1666344419","1667006398","1667006371","1667006355","1667006339","1667006312","1667006290","1667006274","1667006258","1667006240","1667006231","1667006215","1667006193","1667006185","1667006177","1667006169","1667006150","1667006142","1667006134","1667006126","1667006118","1667006100","1667006096","1667006088","1667006070","1667006061","1667006053","1667006045","1667006037","1667006029","1667006010","1667006002","1667005995","1667005987","1667005979","1667005960","1667005952","1667005944","1667005936","1667005928","1667005910","1667019481","1667019473","1667019465","1667019449","1667019430","1667019422","1667019414","1667019406","1667019392","1667019384","1667019376","1667019368","1667019350","1667019341","1667019333","1667019325","1667019317","1667019309","1667019295","1667019287","1667019279","1667019260","1667019252","1667019244","1667019236","1667019210","1667019201","1667019198","1667019180","1667019171","1667019163","1667019155","1667019147","1667019139","1667019120","1667019112","1667019104","1667019090","1667019082","1667019074","1666342360","1666342173","1666342491","1666342335","1666342122","1666342084","1666342262","1666342505","1666342092","1666342017","1666342459","1666342009","1666341967","1666342106","1666342190","1666342475","1666342203","1666342513","1666342050","1666341983","1666348295","1666348562","1666348775","1666348449","1666348350","1666348406","1666348325","1666348678","1666348686","1666348511","1666348244","1666348422","1666348333","1666348759","1666348716","1666352446","1666352241","1666352250","1666352012","1666352195","1666351890","1666352420","1666342440","1666342386","1666342327","1666342181","1666342076","1666342220","1666342300","1666342319","1666342033","1666342483","1666342424","1666341959","1666341975","1666342114","1666342467","1666342394","1666342211","1666342041","1666342025","1666341991","1665930810","1665930535","1665930799","1665930888","1665930659","1665930918","1665930845","1665930705","1665930934","1665930500","1665930837","1665930870","1665930489","1665930578","1665930861","1666346012","1666346179","1666345768","1666346055","1666346411","1666346357","1666346292","1666345962","1666346020","1666346233","1666346438","1666346373","1666346390","1666346128","1666345873","1666345920","1666346322","1666346454","1666346217","1666345750","1666350249","1666350559","1666350451","1666350176","1666350435","1666350362","1666352489","1666352330","1666352497","1666352063","1666352080","1666352284","1667011588","1667011294","1667011332","1667011286","1667011421","1667011359","1667011340","1667011456","1667011561","1667011260","1667011227","1667011308","1667011316","1667011324","1667011278","1667039792","1667039741","1667039733","1667039717","1667039695","1667039687","1667039679","1667039660","1667039644","1667039636","1667039628","1666350532","1666350494","1666350346","1666350478","1666350419","1667027654","1667027735","1667027603","1667027530","1667027514","1667027468","1667027832","1667027689","1667027565","1667027573","1667027662","1667027670","1667027611","1667027620","1667027638","1667027840","1667027816","1667027824","1667027646","1667027794","1667027743","1665928956","1665928930","1665929200","1665929030","1665929162","1665929260","1665929227","1665929324","1665929340","1665929081","1665929090","1665929014","1665929197","1665929308","1665929243","1665929251","1665929278","1665929375","1665928921","1665928948","1665928972","1665929006","1665929022","1665929057","1665929170","1665929189","1665929219","1665929235","1665929359","1665929111","1665929120","1665929294","1666346306","1666346187","1666346063","1666345733","1666346420","1666346349","1666346098","1666345881","1666346330","1666346268","1666346365","1666346462","1666346284","1666346209","1666345814","1666346314","1666345890","1666346403","1666346047","1666345857","1666348660","1666348635","1666348465","1666348392","1666348341","1666348260","1666348473","1666348724","1666348481","1666348538","1666348708","1666350354","1666350320","1666350389","1666350575","1666350141","1666350311","1666350281","1666350133","1666350567","1666350540","1666350214","1666352268","1666352144","1666351938","1666352403","1666352365","1666352136","1667015230","1667015508","1667014960","1667015168","1667015265","1667015036","1667015060","1667015095","1667015184","1667015214","1667015273","1667015303","1667015320","1667015354","1667015400","1667015486","1667015591","1667015567","1667015540","1667015524","1667015451","1667014935","1667014986","1667015010","1667015052","1667015087","1667015109","1667015125","1667015133","1667015141","1667015206","1667015249","1667015257","1667015281","1667015290","1667015435","1667015427","1667015397","1667015362","1667015338","1667022407","1667022660","1667022741","1667022580","1667022695","1667022709","1667022466","1667022768","1667022814","1667022628","1667022342","1667022490","1667022482","1667022245","1667022652","1667022806","1667022270","1667022385","1667022717","1667022725","1667022288","1667022300","1667022318","1667022601","1667022547","1667022458","1667022334","1667022520","1667022636","1667022598","1667022822","1667022512","1667022415","1667022784","1667022555","1667022687","1667022563","1667022431","1667022440","1667022369","1665924969","1665924799","1665924578","1665924659","1665924764","1665924446","1665924462","1665924748","1665924756","1665924802","1665924810","1665924829","1665924837","1665924845","1665924780","1665924691","1665924551","1665924497","1665924500","1665924977","1665924527","1665924594","1665924616","1665924632","1665924861","1665924870","1665924888","1665924896","1665924918","1665924942","1665924950","1665924640","1665924667","1665924675","1665924683","1665924730","1665924713","1665924705","1665924772","1665924853","1666348627","1666348570","1666348589","1666348597","1666348600","1666348309","1666348317","1666348554","1666348694","1666348643","1666348651","1666348619","1666348457","1667027751","1667027760","1667027778","1667027492","1667027549","1667027557","1667027484","1667027697","1667027700","1667027719","1667027727","1667027808","1667027590","1667027581","1667027859","1667027522","1667027786","1667027476","1667027506","1666330736","1666330094","1666330191","1666330825","1666330884","1666331007","1666330752","1666330396","1666330442","1666330515","1666330698","1666330558","1666330574","1666330205","1666330973","1666330248","1666330108","1666330116","1666330132","1666330140","1665927976","1665927852","1665927860","1665928158","1665927941","1665927780","1665928000","1665928166","1665928174","1665927828","1665927836","1665928115","1665928123","1665928026","1665927801","1665927763","1665928042","1665927895","1665927917","1665927747","1665927879","1665928131","1665928140","1665928069","1665928077","1665928018","1665927887","1665927950","1665927968","1665927810","1665927933","1665927844","1665927755","1665927771","1665927798","1665927984","1665928034","1665928050","1665928085","1665928093","1666351903","1666351954","1666352470","1666352314","1666351881","1666352233","1666350222","1666350192","1666350397","1666350290","1666350168","1666350150","1666350516","1666350206","1666350400","1666350524","1666350184","1666350303","1667001639","1667001485","1667001752","1667001566","1667001604","1667001744","1667001620","1667001590","1667001531","1667001647","1667037196","1667037218","1667037234","1667037250","1667037293","1667037315","1667037340","1667037358","1667037374","1667037382","1667037390","1667037404","1667011430","1667011626","1667011570","1667011545","1667011367","1667011375","1667011405","1667011413","1667011146","1667011162","1667011189","1667011219","1667011197","1667032933","1667032925","1667032895","1667032887","1667032852","1667032836","1667032798"]);
    return this.runLancamentosWrite(async()=>{
      const names=['EDUARDO','LEONARDO ROCHA'];
      const norm=(n:string)=>n.trim().toUpperCase()==='CONDE'?'LUCAS CONDE':n.trim().toUpperCase();
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>s.ativo&&norm(s.nome)===name);
        if(matches.length!==1)throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity('administrative-24',{rows:expected,operators:names.map(n=>operators.get(n)!.id)},'admin_20261204_adicional_24_v1');
      const prior=await readContingencia(identity);
      if(prior){this.aplicarContingencia(prior);console.info('[Contingência] adicional 24 já confirmado:',JSON.stringify({novas:prior.rows.length,replayed:true}));return prior.response;}
      const now=new Date().toISOString(),base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      const daily=this.data.lancamentos.filter(r=>getSaoPauloDateStr(Date.parse(r.data))==='2026-12-04');
      const missingPrevious=[...previousCaixas].filter(code=>!daily.some(r=>r.caixa===code));
      const additions:Lancamento[]=[],existing:string[]=[],conflicts:Array<{caixa:string;motivo:string}>=[];
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=base.get(entry.caixa);
        if(box&&box.pedido!==entry.pedido){conflicts.push({caixa:entry.caixa,motivo:'Pedido divergente na Base Geral'});continue;}
        const hits=this.data.lancamentos.filter(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,entry.pedido)||areCodesMatching(r.caixa,entry.pedido)||areCodesMatching(r.pedido,entry.caixa));
        if(hits.length){
          if(hits.length===1&&hits[0].caixa===entry.caixa&&hits[0].pedido===entry.pedido&&hits[0].separador_id===sep.id&&getSaoPauloDateStr(Date.parse(hits[0].data))==='2026-12-04'){
            existing.push(entry.caixa);continue;
          }
          conflicts.push({caixa:entry.caixa,motivo:'Lançamento existente divergente'});continue;
        }
        const duplicate=this.findDuplicateLancamento(entry.caixa,entry.pedido);
        if(duplicate){conflicts.push({caixa:entry.caixa,motivo:'Identificação já utilizada'});continue;}
        const valid=Boolean(box&&Number.isSafeInteger(box.itens)&&box.itens>0);
        additions.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido:entry.pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':'Provisório: número do pedido informado; aguardando confirmação dos materiais.',createdAt:now});
      }
      const all=new Set([...previousCaixas,...expected.map(r=>r.caixa)]);
      const outside=daily.filter(r=>!all.has(r.caixa));
      console.info('[Contingência] conferência 729:',JSON.stringify({anterior:daily.length,existentesDos24:existing.length,novas:additions.length,ausentesDos705:missingPrevious,conflitos:conflicts,foraDaLista:outside.map(r=>({caixa:r.caixa,pedido:r.pedido,separador:r.separador_nome}))}));
      if(conflicts.length||missingPrevious.length||existing.length+additions.length!==24)throw new Error('Conciliação 729 divergente; nenhuma alteração aplicada.');
      const response={lancamentos:additions,totalInserted:additions.length,duplicatesCount:existing.length};
      if(additions.length){
        const saved=await commitContingencia(identity,additions,response,[]);
        this.pendingLancamentosCount+=saved.rows.length;
        await this.publishConfirmedLancamentos(saved.rows,[],true);
      }
      console.info('[Contingência] adicional 24 confirmado:',JSON.stringify({solicitadas:24,novas:additions.length,jaExistentes:existing.length,provisorias:additions.filter(r=>r.pedidoPendente).length,materiais:additions.reduce((n,r)=>n+r.itens,0),porSeparador:Object.fromEntries(names.map(name=>[name,{novas:additions.filter(r=>r.separador_id===operators.get(name)!.id).length,existentes:expected.filter(e=>e.name===name&&existing.includes(e.caixa)).length}])),totalDia:this.data.lancamentos.filter(r=>getSaoPauloDateStr(Date.parse(r.data))==='2026-12-04').length}));
      return response;
    });
  }

  private async registrarAdicional32(){
    const expected=[{"caixa":"1667037196","pedido":"545405016","name":"GUSTAVO"},{"caixa":"1667037218","pedido":"545427509","name":"GUSTAVO"},{"caixa":"1667037234","pedido":"545430508","name":"GUSTAVO"},{"caixa":"1667037250","pedido":"545442856","name":"GUSTAVO"},{"caixa":"1667037293","pedido":"545444053","name":"GUSTAVO"},{"caixa":"1667037315","pedido":"545444662","name":"GUSTAVO"},{"caixa":"1667037340","pedido":"545446207","name":"GUSTAVO"},{"caixa":"1667037358","pedido":"545448749","name":"GUSTAVO"},{"caixa":"1667037374","pedido":"545450822","name":"GUSTAVO"},{"caixa":"1667037382","pedido":"545465500","name":"GUSTAVO"},{"caixa":"1667037390","pedido":"545473590","name":"GUSTAVO"},{"caixa":"1667037404","pedido":"545479496","name":"GUSTAVO"},{"caixa":"1667011430","pedido":"545453390","name":"GUSTAVO"},{"caixa":"1667011626","pedido":"545483159","name":"GUSTAVO"},{"caixa":"1667011570","pedido":"545476086","name":"GUSTAVO"},{"caixa":"1667011545","pedido":"545473007","name":"GUSTAVO"},{"caixa":"1667011367","pedido":"545447814","name":"GUSTAVO"},{"caixa":"1667011375","pedido":"545450480","name":"GUSTAVO"},{"caixa":"1667011405","pedido":"545451057","name":"GUSTAVO"},{"caixa":"1667011413","pedido":"545452136","name":"GUSTAVO"},{"caixa":"1667011146","pedido":"545297288","name":"GUSTAVO"},{"caixa":"1667011162","pedido":"545307421","name":"GUSTAVO"},{"caixa":"1667011189","pedido":"545316087","name":"GUSTAVO"},{"caixa":"1667011219","pedido":"545344374","name":"GUSTAVO"},{"caixa":"1667011197","pedido":"545318876","name":"GUSTAVO"},{"caixa":"1667032933","pedido":"545480206","name":"LUCAS CONDE"},{"caixa":"1667032925","pedido":"545477566","name":"LUCAS CONDE"},{"caixa":"1667032895","pedido":"545467215","name":"LUCAS CONDE"},{"caixa":"1667032887","pedido":"545464377","name":"LUCAS CONDE"},{"caixa":"1667032852","pedido":"545462808","name":"LUCAS CONDE"},{"caixa":"1667032836","pedido":"545462519","name":"LUCAS CONDE"},{"caixa":"1667032798","pedido":"545462158","name":"LUCAS CONDE"}];
    const previousCaixas=new Set(["1666337064","1666336963","1666336920","1666336777","1666336874","1666337153","1666337170","1666337366","1666336807","1666337080","1666337102","1666337129","1666337137","1666336980","1666336998","1666337030","1666337056","1666336955","1666336939","1666336947","1666336904","1666336912","1666336815","1666337196","1666337218","1666337242","1666337285","1666337307","1666337315","1666337331","1666337358","1666336823","1666336831","1666336840","1666336858","1666336866","1666336750","1666336769","1666336785","1666336793","1666344117","1666344257","1666344389","1666344176","1666344311","1666344346","1666344192","1666344265","1666344087","1666344400","1666344338","1666344273","1666344141","1666344354","1666344508","1666344427","1666344443","1666344370","1666344290","1666344486","1666350230","1666350427","1666350460","1666350508","1666350370","1666350443","1667064746","1667064789","1667064754","1667064762","1667064797","1667064770","1666352047","1666351873","1666351970","1666352462","1666352098","1665930942","1665930829","1665930802","1665930713","1665930608","1665930896","1665930853","1665930497","1665930764","1665930624","1665930748","1665930900","1665930560","1665930675","1665930926","1666344397","1666343986","1666344001","1666344230","1666344281","1666344532","1666344125","1666344060","1666344028","1666344320","1666344303","1666344214","1666344540","1666344362","1666344516","1666344435","1666344460","1666344044","1666344559","1666344419","1667006398","1667006371","1667006355","1667006339","1667006312","1667006290","1667006274","1667006258","1667006240","1667006231","1667006215","1667006193","1667006185","1667006177","1667006169","1667006150","1667006142","1667006134","1667006126","1667006118","1667006100","1667006096","1667006088","1667006070","1667006061","1667006053","1667006045","1667006037","1667006029","1667006010","1667006002","1667005995","1667005987","1667005979","1667005960","1667005952","1667005944","1667005936","1667005928","1667005910","1667019481","1667019473","1667019465","1667019449","1667019430","1667019422","1667019414","1667019406","1667019392","1667019384","1667019376","1667019368","1667019350","1667019341","1667019333","1667019325","1667019317","1667019309","1667019295","1667019287","1667019279","1667019260","1667019252","1667019244","1667019236","1667019210","1667019201","1667019198","1667019180","1667019171","1667019163","1667019155","1667019147","1667019139","1667019120","1667019112","1667019104","1667019090","1667019082","1667019074","1666342360","1666342173","1666342491","1666342335","1666342122","1666342084","1666342262","1666342505","1666342092","1666342017","1666342459","1666342009","1666341967","1666342106","1666342190","1666342475","1666342203","1666342513","1666342050","1666341983","1666348295","1666348562","1666348775","1666348449","1666348350","1666348406","1666348325","1666348678","1666348686","1666348511","1666348244","1666348422","1666348333","1666348759","1666348716","1666352446","1666352241","1666352250","1666352012","1666352195","1666351890","1666352420","1666342440","1666342386","1666342327","1666342181","1666342076","1666342220","1666342300","1666342319","1666342033","1666342483","1666342424","1666341959","1666341975","1666342114","1666342467","1666342394","1666342211","1666342041","1666342025","1666341991","1665930810","1665930535","1665930799","1665930888","1665930659","1665930918","1665930845","1665930705","1665930934","1665930500","1665930837","1665930870","1665930489","1665930578","1665930861","1666346012","1666346179","1666345768","1666346055","1666346411","1666346357","1666346292","1666345962","1666346020","1666346233","1666346438","1666346373","1666346390","1666346128","1666345873","1666345920","1666346322","1666346454","1666346217","1666345750","1666350249","1666350559","1666350451","1666350176","1666350435","1666350362","1666352489","1666352330","1666352497","1666352063","1666352080","1666352284","1667011588","1667011294","1667011332","1667011286","1667011421","1667011359","1667011340","1667011456","1667011561","1667011260","1667011227","1667011308","1667011316","1667011324","1667011278","1667039792","1667039741","1667039733","1667039717","1667039695","1667039687","1667039679","1667039660","1667039644","1667039636","1667039628","1666350532","1666350494","1666350346","1666350478","1666350419","1667027654","1667027735","1667027603","1667027530","1667027514","1667027468","1667027832","1667027689","1667027565","1667027573","1667027662","1667027670","1667027611","1667027620","1667027638","1667027840","1667027816","1667027824","1667027646","1667027794","1667027743","1665928956","1665928930","1665929200","1665929030","1665929162","1665929260","1665929227","1665929324","1665929340","1665929081","1665929090","1665929014","1665929197","1665929308","1665929243","1665929251","1665929278","1665929375","1665928921","1665928948","1665928972","1665929006","1665929022","1665929057","1665929170","1665929189","1665929219","1665929235","1665929359","1665929111","1665929120","1665929294","1666346306","1666346187","1666346063","1666345733","1666346420","1666346349","1666346098","1666345881","1666346330","1666346268","1666346365","1666346462","1666346284","1666346209","1666345814","1666346314","1666345890","1666346403","1666346047","1666345857","1666348660","1666348635","1666348465","1666348392","1666348341","1666348260","1666348473","1666348724","1666348481","1666348538","1666348708","1666350354","1666350320","1666350389","1666350575","1666350141","1666350311","1666350281","1666350133","1666350567","1666350540","1666350214","1666352268","1666352144","1666351938","1666352403","1666352365","1666352136","1667015230","1667015508","1667014960","1667015168","1667015265","1667015036","1667015060","1667015095","1667015184","1667015214","1667015273","1667015303","1667015320","1667015354","1667015400","1667015486","1667015591","1667015567","1667015540","1667015524","1667015451","1667014935","1667014986","1667015010","1667015052","1667015087","1667015109","1667015125","1667015133","1667015141","1667015206","1667015249","1667015257","1667015281","1667015290","1667015435","1667015427","1667015397","1667015362","1667015338","1667022407","1667022660","1667022741","1667022580","1667022695","1667022709","1667022466","1667022768","1667022814","1667022628","1667022342","1667022490","1667022482","1667022245","1667022652","1667022806","1667022270","1667022385","1667022717","1667022725","1667022288","1667022300","1667022318","1667022601","1667022547","1667022458","1667022334","1667022520","1667022636","1667022598","1667022822","1667022512","1667022415","1667022784","1667022555","1667022687","1667022563","1667022431","1667022440","1667022369","1665924969","1665924799","1665924578","1665924659","1665924764","1665924446","1665924462","1665924748","1665924756","1665924802","1665924810","1665924829","1665924837","1665924845","1665924780","1665924691","1665924551","1665924497","1665924500","1665924977","1665924527","1665924594","1665924616","1665924632","1665924861","1665924870","1665924888","1665924896","1665924918","1665924942","1665924950","1665924640","1665924667","1665924675","1665924683","1665924730","1665924713","1665924705","1665924772","1665924853","1666348627","1666348570","1666348589","1666348597","1666348600","1666348309","1666348317","1666348554","1666348694","1666348643","1666348651","1666348619","1666348457","1667027751","1667027760","1667027778","1667027492","1667027549","1667027557","1667027484","1667027697","1667027700","1667027719","1667027727","1667027808","1667027590","1667027581","1667027859","1667027522","1667027786","1667027476","1667027506","1666330736","1666330094","1666330191","1666330825","1666330884","1666331007","1666330752","1666330396","1666330442","1666330515","1666330698","1666330558","1666330574","1666330205","1666330973","1666330248","1666330108","1666330116","1666330132","1666330140","1665927976","1665927852","1665927860","1665928158","1665927941","1665927780","1665928000","1665928166","1665928174","1665927828","1665927836","1665928115","1665928123","1665928026","1665927801","1665927763","1665928042","1665927895","1665927917","1665927747","1665927879","1665928131","1665928140","1665928069","1665928077","1665928018","1665927887","1665927950","1665927968","1665927810","1665927933","1665927844","1665927755","1665927771","1665927798","1665927984","1665928034","1665928050","1665928085","1665928093","1666351903","1666351954","1666352470","1666352314","1666351881","1666352233","1666350222","1666350192","1666350397","1666350290","1666350168","1666350150","1666350516","1666350206","1666350400","1666350524","1666350184","1666350303","1667001639","1667001485","1667001752","1667001566","1667001604","1667001744","1667001620","1667001590","1667001531","1667001647"]);
    return this.runLancamentosWrite(async()=>{
      const names=['GUSTAVO','LUCAS CONDE'];
      const norm=(n:string)=>n.trim().toUpperCase()==='CONDE'?'LUCAS CONDE':n.trim().toUpperCase();
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>s.ativo&&norm(s.nome)===name);
        if(matches.length!==1)throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity('administrative-32',{rows:expected,operators:names.map(n=>operators.get(n)!.id)},'admin_20261204_adicional_32_v1');
      const prior=await readContingencia(identity);
      if(prior){this.aplicarContingencia(prior);console.info('[Contingência] adicional 32 já confirmado:',JSON.stringify({novas:prior.rows.length,replayed:true}));return prior.response;}
      const now=new Date().toISOString(),base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      const daily=this.data.lancamentos.filter(r=>getSaoPauloDateStr(Date.parse(r.data))==='2026-12-04');
      const missingPrevious=[...previousCaixas].filter(code=>!daily.some(r=>r.caixa===code));
      const additions:Lancamento[]=[],existing:string[]=[],conflicts:Array<{caixa:string;motivo:string}>=[];
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=base.get(entry.caixa);
        if(box&&box.pedido!==entry.pedido){conflicts.push({caixa:entry.caixa,motivo:'Pedido divergente na Base Geral'});continue;}
        const hits=this.data.lancamentos.filter(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,entry.pedido)||areCodesMatching(r.caixa,entry.pedido)||areCodesMatching(r.pedido,entry.caixa));
        if(hits.length){
          if(hits.length===1&&hits[0].caixa===entry.caixa&&hits[0].pedido===entry.pedido&&hits[0].separador_id===sep.id&&getSaoPauloDateStr(Date.parse(hits[0].data))==='2026-12-04'){
            existing.push(entry.caixa);continue;
          }
          conflicts.push({caixa:entry.caixa,motivo:'Lançamento existente divergente'});continue;
        }
        const duplicate=this.findDuplicateLancamento(entry.caixa,entry.pedido);
        if(duplicate){conflicts.push({caixa:entry.caixa,motivo:'Identificação já utilizada'});continue;}
        const valid=Boolean(box&&Number.isSafeInteger(box.itens)&&box.itens>0);
        additions.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido:entry.pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':'Provisório: número do pedido informado; aguardando confirmação dos materiais.',createdAt:now});
      }
      const all=new Set([...previousCaixas,...expected.map(r=>r.caixa)]);
      const outside=daily.filter(r=>!all.has(r.caixa));
      console.info('[Contingência] conferência 705:',JSON.stringify({anterior:daily.length,existentesDos32:existing.length,novas:additions.length,ausentesDos673:missingPrevious,conflitos:conflicts,foraDaLista:outside.map(r=>({caixa:r.caixa,pedido:r.pedido,separador:r.separador_nome}))}));
      if(conflicts.length||missingPrevious.length||existing.length+additions.length!==32)throw new Error('Conciliação 705 divergente; nenhuma alteração aplicada.');
      const response={lancamentos:additions,totalInserted:additions.length,duplicatesCount:existing.length};
      if(additions.length){
        const saved=await commitContingencia(identity,additions,response,[]);
        this.pendingLancamentosCount+=saved.rows.length;
        await this.publishConfirmedLancamentos(saved.rows,[],true);
      }
      console.info('[Contingência] adicional 32 confirmado:',JSON.stringify({solicitadas:32,novas:additions.length,jaExistentes:existing.length,provisorias:additions.filter(r=>r.pedidoPendente).length,materiais:additions.reduce((n,r)=>n+r.itens,0),porSeparador:Object.fromEntries(names.map(name=>[name,{novas:additions.filter(r=>r.separador_id===operators.get(name)!.id).length,existentes:expected.filter(e=>e.name===name&&existing.includes(e.caixa)).length}])),totalDia:this.data.lancamentos.filter(r=>getSaoPauloDateStr(Date.parse(r.data))==='2026-12-04').length}));
      return response;
    });
  }

  private async reconciliarLista673(){
    const expected=[{"caixa":"1666337064","pedido":"545257703","name":"BRUNO HENRIQUE"},{"caixa":"1666336963","pedido":"545246192","name":"BRUNO HENRIQUE"},{"caixa":"1666336920","pedido":"545214324","name":"BRUNO HENRIQUE"},{"caixa":"1666336777","pedido":"545092308","name":"BRUNO HENRIQUE"},{"caixa":"1666336874","pedido":"545180409","name":"BRUNO HENRIQUE"},{"caixa":"1666337153","pedido":"545265634","name":"BRUNO HENRIQUE"},{"caixa":"1666337170","pedido":"545268949","name":"BRUNO HENRIQUE"},{"caixa":"1666337366","pedido":"545279697","name":"BRUNO HENRIQUE"},{"caixa":"1666336807","pedido":"545128604","name":"BRUNO HENRIQUE"},{"caixa":"1666337080","pedido":"545258990","name":"BRUNO HENRIQUE"},{"caixa":"1666337102","pedido":"545259928","name":"BRUNO HENRIQUE"},{"caixa":"1666337129","pedido":"545263792","name":"BRUNO HENRIQUE"},{"caixa":"1666337137","pedido":"545264459","name":"BRUNO HENRIQUE"},{"caixa":"1666336980","pedido":"545246899","name":"BRUNO HENRIQUE"},{"caixa":"1666336998","pedido":"545247790","name":"BRUNO HENRIQUE"},{"caixa":"1666337030","pedido":"545254099","name":"BRUNO HENRIQUE"},{"caixa":"1666337056","pedido":"545255556","name":"BRUNO HENRIQUE"},{"caixa":"1666336955","pedido":"545246046","name":"BRUNO HENRIQUE"},{"caixa":"1666336939","pedido":"545232314","name":"BRUNO HENRIQUE"},{"caixa":"1666336947","pedido":"545245798","name":"BRUNO HENRIQUE"},{"caixa":"1666336904","pedido":"545182335","name":"BRUNO HENRIQUE"},{"caixa":"1666336912","pedido":"545192391","name":"BRUNO HENRIQUE"},{"caixa":"1666336815","pedido":"545138034","name":"BRUNO HENRIQUE"},{"caixa":"1666337196","pedido":"545269621","name":"BRUNO HENRIQUE"},{"caixa":"1666337218","pedido":"545270362","name":"BRUNO HENRIQUE"},{"caixa":"1666337242","pedido":"545271327","name":"BRUNO HENRIQUE"},{"caixa":"1666337285","pedido":"545274436","name":"BRUNO HENRIQUE"},{"caixa":"1666337307","pedido":"545275087","name":"BRUNO HENRIQUE"},{"caixa":"1666337315","pedido":"545275133","name":"BRUNO HENRIQUE"},{"caixa":"1666337331","pedido":"545276678","name":"BRUNO HENRIQUE"},{"caixa":"1666337358","pedido":"545277266","name":"BRUNO HENRIQUE"},{"caixa":"1666336823","pedido":"545143256","name":"BRUNO HENRIQUE"},{"caixa":"1666336831","pedido":"545153905","name":"BRUNO HENRIQUE"},{"caixa":"1666336840","pedido":"545164768","name":"BRUNO HENRIQUE"},{"caixa":"1666336858","pedido":"545167196","name":"BRUNO HENRIQUE"},{"caixa":"1666336866","pedido":"545177946","name":"BRUNO HENRIQUE"},{"caixa":"1666336750","pedido":"545054976","name":"BRUNO HENRIQUE"},{"caixa":"1666336769","pedido":"545071851","name":"BRUNO HENRIQUE"},{"caixa":"1666336785","pedido":"545099648","name":"BRUNO HENRIQUE"},{"caixa":"1666336793","pedido":"545101494","name":"BRUNO HENRIQUE"},{"caixa":"1666344117","pedido":"545109556","name":"BRUNO HENRIQUE"},{"caixa":"1666344257","pedido":"545170138","name":"BRUNO HENRIQUE"},{"caixa":"1666344389","pedido":"545248400","name":"BRUNO HENRIQUE"},{"caixa":"1666344176","pedido":"545127478","name":"BRUNO HENRIQUE"},{"caixa":"1666344311","pedido":"545223382","name":"BRUNO HENRIQUE"},{"caixa":"1666344346","pedido":"545236775","name":"BRUNO HENRIQUE"},{"caixa":"1666344192","pedido":"545133181","name":"BRUNO HENRIQUE"},{"caixa":"1666344265","pedido":"545171603","name":"BRUNO HENRIQUE"},{"caixa":"1666344087","pedido":"545108928","name":"BRUNO HENRIQUE"},{"caixa":"1666344400","pedido":"545253748","name":"BRUNO HENRIQUE"},{"caixa":"1666344338","pedido":"545225365","name":"BRUNO HENRIQUE"},{"caixa":"1666344273","pedido":"545176097","name":"BRUNO HENRIQUE"},{"caixa":"1666344141","pedido":"545127315","name":"BRUNO HENRIQUE"},{"caixa":"1666344354","pedido":"545237960","name":"BRUNO HENRIQUE"},{"caixa":"1666344508","pedido":"545269253","name":"BRUNO HENRIQUE"},{"caixa":"1666344427","pedido":"545257285","name":"BRUNO HENRIQUE"},{"caixa":"1666344443","pedido":"545259936","name":"BRUNO HENRIQUE"},{"caixa":"1666344370","pedido":"545247771","name":"BRUNO HENRIQUE"},{"caixa":"1666344290","pedido":"545199820","name":"BRUNO HENRIQUE"},{"caixa":"1666344486","pedido":"545267042","name":"BRUNO HENRIQUE"},{"caixa":"1666350230","pedido":"545145102","name":"BRUNO HENRIQUE"},{"caixa":"1666350427","pedido":"545239080","name":"BRUNO HENRIQUE"},{"caixa":"1666350460","pedido":"545253657","name":"BRUNO HENRIQUE"},{"caixa":"1666350508","pedido":"545256216","name":"BRUNO HENRIQUE"},{"caixa":"1666350370","pedido":"545201336","name":"BRUNO HENRIQUE"},{"caixa":"1666350443","pedido":"545250841","name":"BRUNO HENRIQUE"},{"caixa":"1667064746","pedido":"545207771","name":"BRUNO HENRIQUE"},{"caixa":"1667064789","pedido":"545269168","name":"BRUNO HENRIQUE"},{"caixa":"1667064754","pedido":"545210711","name":"BRUNO HENRIQUE"},{"caixa":"1667064762","pedido":"545220008","name":"BRUNO HENRIQUE"},{"caixa":"1667064797","pedido":"545287961","name":"BRUNO HENRIQUE"},{"caixa":"1667064770","pedido":"545263844","name":"BRUNO HENRIQUE"},{"caixa":"1666352047","pedido":"545111958","name":"BRUNO HENRIQUE"},{"caixa":"1666351873","pedido":"545052515","name":"BRUNO HENRIQUE"},{"caixa":"1666351970","pedido":"545082168","name":"BRUNO HENRIQUE"},{"caixa":"1666352462","pedido":"545274264","name":"BRUNO HENRIQUE"},{"caixa":"1666352098","pedido":"545159802","name":"BRUNO HENRIQUE"},{"caixa":"1665930942","pedido":"545218961","name":"DAIANE TEREZA"},{"caixa":"1665930829","pedido":"545119138","name":"DAIANE TEREZA"},{"caixa":"1665930802","pedido":"545115574","name":"DAIANE TEREZA"},{"caixa":"1665930713","pedido":"545075105","name":"DAIANE TEREZA"},{"caixa":"1665930608","pedido":"545061739","name":"DAIANE TEREZA"},{"caixa":"1665930896","pedido":"545130816","name":"DAIANE TEREZA"},{"caixa":"1665930853","pedido":"545127111","name":"DAIANE TEREZA"},{"caixa":"1665930497","pedido":"545052855","name":"DAIANE TEREZA"},{"caixa":"1665930764","pedido":"545103171","name":"DAIANE TEREZA"},{"caixa":"1665930624","pedido":"545062343","name":"DAIANE TEREZA"},{"caixa":"1665930748","pedido":"545095601","name":"DAIANE TEREZA"},{"caixa":"1665930900","pedido":"545132458","name":"DAIANE TEREZA"},{"caixa":"1665930560","pedido":"545057829","name":"DAIANE TEREZA"},{"caixa":"1665930675","pedido":"545066648","name":"DAIANE TEREZA"},{"caixa":"1665930926","pedido":"545136029","name":"DAIANE TEREZA"},{"caixa":"1666344397","pedido":"545249471","name":"DAIANE TEREZA"},{"caixa":"1666343986","pedido":"545054548","name":"DAIANE TEREZA"},{"caixa":"1666344001","pedido":"545055040","name":"DAIANE TEREZA"},{"caixa":"1666344230","pedido":"545152025","name":"DAIANE TEREZA"},{"caixa":"1666344281","pedido":"545183661","name":"DAIANE TEREZA"},{"caixa":"1666344532","pedido":"545273279","name":"DAIANE TEREZA"},{"caixa":"1666344125","pedido":"545120052","name":"DAIANE TEREZA"},{"caixa":"1666344060","pedido":"545074581","name":"DAIANE TEREZA"},{"caixa":"1666344028","pedido":"545059029","name":"DAIANE TEREZA"},{"caixa":"1666344320","pedido":"545224037","name":"DAIANE TEREZA"},{"caixa":"1666344303","pedido":"545207148","name":"DAIANE TEREZA"},{"caixa":"1666344214","pedido":"545151884","name":"DAIANE TEREZA"},{"caixa":"1666344540","pedido":"545274100","name":"DAIANE TEREZA"},{"caixa":"1666344362","pedido":"545239493","name":"DAIANE TEREZA"},{"caixa":"1666344516","pedido":"545269784","name":"DAIANE TEREZA"},{"caixa":"1666344435","pedido":"545259534","name":"DAIANE TEREZA"},{"caixa":"1666344460","pedido":"545265586","name":"DAIANE TEREZA"},{"caixa":"1666344044","pedido":"545060792","name":"DAIANE TEREZA"},{"caixa":"1666344559","pedido":"545274532","name":"DAIANE TEREZA"},{"caixa":"1666344419","pedido":"545253970","name":"DAIANE TEREZA"},{"caixa":"1667006398","pedido":"545483130","name":"DAIANE TEREZA"},{"caixa":"1667006371","pedido":"545483046","name":"DAIANE TEREZA"},{"caixa":"1667006355","pedido":"545482790","name":"DAIANE TEREZA"},{"caixa":"1667006339","pedido":"545477941","name":"DAIANE TEREZA"},{"caixa":"1667006312","pedido":"545477939","name":"DAIANE TEREZA"},{"caixa":"1667006290","pedido":"545476795","name":"DAIANE TEREZA"},{"caixa":"1667006274","pedido":"545476480","name":"DAIANE TEREZA"},{"caixa":"1667006258","pedido":"545471734","name":"DAIANE TEREZA"},{"caixa":"1667006240","pedido":"545471348","name":"DAIANE TEREZA"},{"caixa":"1667006231","pedido":"545470784","name":"DAIANE TEREZA"},{"caixa":"1667006215","pedido":"545469716","name":"DAIANE TEREZA"},{"caixa":"1667006193","pedido":"545467469","name":"DAIANE TEREZA"},{"caixa":"1667006185","pedido":"545465962","name":"DAIANE TEREZA"},{"caixa":"1667006177","pedido":"545459873","name":"DAIANE TEREZA"},{"caixa":"1667006169","pedido":"545459399","name":"DAIANE TEREZA"},{"caixa":"1667006150","pedido":"545458885","name":"DAIANE TEREZA"},{"caixa":"1667006142","pedido":"545456241","name":"DAIANE TEREZA"},{"caixa":"1667006134","pedido":"545455089","name":"DAIANE TEREZA"},{"caixa":"1667006126","pedido":"545453686","name":"DAIANE TEREZA"},{"caixa":"1667006118","pedido":"545450699","name":"DAIANE TEREZA"},{"caixa":"1667006100","pedido":"545450544","name":"DAIANE TEREZA"},{"caixa":"1667006096","pedido":"545450378","name":"DAIANE TEREZA"},{"caixa":"1667006088","pedido":"545444043","name":"DAIANE TEREZA"},{"caixa":"1667006070","pedido":"545428833","name":"DAIANE TEREZA"},{"caixa":"1667006061","pedido":"545423558","name":"DAIANE TEREZA"},{"caixa":"1667006053","pedido":"545422991","name":"DAIANE TEREZA"},{"caixa":"1667006045","pedido":"545419863","name":"DAIANE TEREZA"},{"caixa":"1667006037","pedido":"545410016","name":"DAIANE TEREZA"},{"caixa":"1667006029","pedido":"545409394","name":"DAIANE TEREZA"},{"caixa":"1667006010","pedido":"545407905","name":"DAIANE TEREZA"},{"caixa":"1667006002","pedido":"545407634","name":"DAIANE TEREZA"},{"caixa":"1667005995","pedido":"545399519","name":"DAIANE TEREZA"},{"caixa":"1667005987","pedido":"545386803","name":"DAIANE TEREZA"},{"caixa":"1667005979","pedido":"545381110","name":"DAIANE TEREZA"},{"caixa":"1667005960","pedido":"545306837","name":"DAIANE TEREZA"},{"caixa":"1667005952","pedido":"545297295","name":"DAIANE TEREZA"},{"caixa":"1667005944","pedido":"545296965","name":"DAIANE TEREZA"},{"caixa":"1667005936","pedido":"545285418","name":"DAIANE TEREZA"},{"caixa":"1667005928","pedido":"545281293","name":"DAIANE TEREZA"},{"caixa":"1667005910","pedido":"545281046","name":"DAIANE TEREZA"},{"caixa":"1667019481","pedido":"545483677","name":"DAIANE TEREZA"},{"caixa":"1667019473","pedido":"545481707","name":"DAIANE TEREZA"},{"caixa":"1667019465","pedido":"545470613","name":"DAIANE TEREZA"},{"caixa":"1667019449","pedido":"545464713","name":"DAIANE TEREZA"},{"caixa":"1667019430","pedido":"545463033","name":"DAIANE TEREZA"},{"caixa":"1667019422","pedido":"545460899","name":"DAIANE TEREZA"},{"caixa":"1667019414","pedido":"545460232","name":"DAIANE TEREZA"},{"caixa":"1667019406","pedido":"545458547","name":"DAIANE TEREZA"},{"caixa":"1667019392","pedido":"545456334","name":"DAIANE TEREZA"},{"caixa":"1667019384","pedido":"545439950","name":"DAIANE TEREZA"},{"caixa":"1667019376","pedido":"545429279","name":"DAIANE TEREZA"},{"caixa":"1667019368","pedido":"545428353","name":"DAIANE TEREZA"},{"caixa":"1667019350","pedido":"545421491","name":"DAIANE TEREZA"},{"caixa":"1667019341","pedido":"545400567","name":"DAIANE TEREZA"},{"caixa":"1667019333","pedido":"545393597","name":"DAIANE TEREZA"},{"caixa":"1667019325","pedido":"545392860","name":"DAIANE TEREZA"},{"caixa":"1667019317","pedido":"545391813","name":"DAIANE TEREZA"},{"caixa":"1667019309","pedido":"545390611","name":"DAIANE TEREZA"},{"caixa":"1667019295","pedido":"545387326","name":"DAIANE TEREZA"},{"caixa":"1667019287","pedido":"545385138","name":"DAIANE TEREZA"},{"caixa":"1667019279","pedido":"545381237","name":"DAIANE TEREZA"},{"caixa":"1667019260","pedido":"545378330","name":"DAIANE TEREZA"},{"caixa":"1667019252","pedido":"545373071","name":"DAIANE TEREZA"},{"caixa":"1667019244","pedido":"545371018","name":"DAIANE TEREZA"},{"caixa":"1667019236","pedido":"545364350","name":"DAIANE TEREZA"},{"caixa":"1667019210","pedido":"545364103","name":"DAIANE TEREZA"},{"caixa":"1667019201","pedido":"545358361","name":"DAIANE TEREZA"},{"caixa":"1667019198","pedido":"545351329","name":"DAIANE TEREZA"},{"caixa":"1667019180","pedido":"545341244","name":"DAIANE TEREZA"},{"caixa":"1667019171","pedido":"545334185","name":"DAIANE TEREZA"},{"caixa":"1667019163","pedido":"545330346","name":"DAIANE TEREZA"},{"caixa":"1667019155","pedido":"545326244","name":"DAIANE TEREZA"},{"caixa":"1667019147","pedido":"545324380","name":"DAIANE TEREZA"},{"caixa":"1667019139","pedido":"545322260","name":"DAIANE TEREZA"},{"caixa":"1667019120","pedido":"545305005","name":"DAIANE TEREZA"},{"caixa":"1667019112","pedido":"545304621","name":"DAIANE TEREZA"},{"caixa":"1667019104","pedido":"545287143","name":"DAIANE TEREZA"},{"caixa":"1667019090","pedido":"545285724","name":"DAIANE TEREZA"},{"caixa":"1667019082","pedido":"545282003","name":"DAIANE TEREZA"},{"caixa":"1667019074","pedido":"545281510","name":"DAIANE TEREZA"},{"caixa":"1666342360","pedido":"545245377","name":"EDUARDO"},{"caixa":"1666342173","pedido":"545184813","name":"EDUARDO"},{"caixa":"1666342491","pedido":"545272043","name":"EDUARDO"},{"caixa":"1666342335","pedido":"545242458","name":"EDUARDO"},{"caixa":"1666342122","pedido":"545183860","name":"EDUARDO"},{"caixa":"1666342084","pedido":"545165094","name":"EDUARDO"},{"caixa":"1666342262","pedido":"545216460","name":"EDUARDO"},{"caixa":"1666342505","pedido":"545274694","name":"EDUARDO"},{"caixa":"1666342092","pedido":"545167337","name":"EDUARDO"},{"caixa":"1666342017","pedido":"545131503","name":"EDUARDO"},{"caixa":"1666342459","pedido":"545259615","name":"EDUARDO"},{"caixa":"1666342009","pedido":"545130352","name":"EDUARDO"},{"caixa":"1666341967","pedido":"545060328","name":"EDUARDO"},{"caixa":"1666342106","pedido":"545177573","name":"EDUARDO"},{"caixa":"1666342190","pedido":"545196546","name":"EDUARDO"},{"caixa":"1666342475","pedido":"545265040","name":"EDUARDO"},{"caixa":"1666342203","pedido":"545203660","name":"EDUARDO"},{"caixa":"1666342513","pedido":"545276485","name":"EDUARDO"},{"caixa":"1666342050","pedido":"545155975","name":"EDUARDO"},{"caixa":"1666341983","pedido":"545097299","name":"EDUARDO"},{"caixa":"1666348295","pedido":"545084548","name":"EDUARDO"},{"caixa":"1666348562","pedido":"545198641","name":"EDUARDO"},{"caixa":"1666348775","pedido":"545278691","name":"EDUARDO"},{"caixa":"1666348449","pedido":"545147761","name":"EDUARDO"},{"caixa":"1666348350","pedido":"545128891","name":"EDUARDO"},{"caixa":"1666348406","pedido":"545139692","name":"EDUARDO"},{"caixa":"1666348325","pedido":"545096945","name":"EDUARDO"},{"caixa":"1666348678","pedido":"545261819","name":"EDUARDO"},{"caixa":"1666348686","pedido":"545269946","name":"EDUARDO"},{"caixa":"1666348511","pedido":"545175445","name":"EDUARDO"},{"caixa":"1666348244","pedido":"545052454","name":"EDUARDO"},{"caixa":"1666348422","pedido":"545142125","name":"EDUARDO"},{"caixa":"1666348333","pedido":"545110523","name":"EDUARDO"},{"caixa":"1666348759","pedido":"545277603","name":"EDUARDO"},{"caixa":"1666348716","pedido":"545272540","name":"EDUARDO"},{"caixa":"1666352446","pedido":"545268513","name":"EDUARDO"},{"caixa":"1666352241","pedido":"545195950","name":"EDUARDO"},{"caixa":"1666352250","pedido":"545209997","name":"EDUARDO"},{"caixa":"1666352012","pedido":"545105087","name":"EDUARDO"},{"caixa":"1666352195","pedido":"545194726","name":"EDUARDO"},{"caixa":"1666351890","pedido":"545052867","name":"EDUARDO"},{"caixa":"1666352420","pedido":"545259616","name":"EDUARDO"},{"caixa":"1666342440","pedido":"545259029","name":"GABRIEL BORGES"},{"caixa":"1666342386","pedido":"545251876","name":"GABRIEL BORGES"},{"caixa":"1666342327","pedido":"545241681","name":"GABRIEL BORGES"},{"caixa":"1666342181","pedido":"545186715","name":"GABRIEL BORGES"},{"caixa":"1666342076","pedido":"545159151","name":"GABRIEL BORGES"},{"caixa":"1666342220","pedido":"545213260","name":"GABRIEL BORGES"},{"caixa":"1666342300","pedido":"545225651","name":"GABRIEL BORGES"},{"caixa":"1666342319","pedido":"545241552","name":"GABRIEL BORGES"},{"caixa":"1666342033","pedido":"545147192","name":"GABRIEL BORGES"},{"caixa":"1666342483","pedido":"545268864","name":"GABRIEL BORGES"},{"caixa":"1666342424","pedido":"545257915","name":"GABRIEL BORGES"},{"caixa":"1666341959","pedido":"545057638","name":"GABRIEL BORGES"},{"caixa":"1666341975","pedido":"545067337","name":"GABRIEL BORGES"},{"caixa":"1666342114","pedido":"545183222","name":"GABRIEL BORGES"},{"caixa":"1666342467","pedido":"545261432","name":"GABRIEL BORGES"},{"caixa":"1666342394","pedido":"545257401","name":"GABRIEL BORGES"},{"caixa":"1666342211","pedido":"545209689","name":"GABRIEL BORGES"},{"caixa":"1666342041","pedido":"545147558","name":"GABRIEL BORGES"},{"caixa":"1666342025","pedido":"545138239","name":"GABRIEL BORGES"},{"caixa":"1666341991","pedido":"545115610","name":"GABRIEL BORGES"},{"caixa":"1665930810","pedido":"545115701","name":"GABRIEL BORGES"},{"caixa":"1665930535","pedido":"545055253","name":"GABRIEL BORGES"},{"caixa":"1665930799","pedido":"545112107","name":"GABRIEL BORGES"},{"caixa":"1665930888","pedido":"545129607","name":"GABRIEL BORGES"},{"caixa":"1665930659","pedido":"545065949","name":"GABRIEL BORGES"},{"caixa":"1665930918","pedido":"545134439","name":"GABRIEL BORGES"},{"caixa":"1665930845","pedido":"545125766","name":"GABRIEL BORGES"},{"caixa":"1665930705","pedido":"545073508","name":"GABRIEL BORGES"},{"caixa":"1665930934","pedido":"545136338","name":"GABRIEL BORGES"},{"caixa":"1665930500","pedido":"545054695","name":"GABRIEL BORGES"},{"caixa":"1665930837","pedido":"545122505","name":"GABRIEL BORGES"},{"caixa":"1665930870","pedido":"545127998","name":"GABRIEL BORGES"},{"caixa":"1665930489","pedido":"545050956","name":"GABRIEL BORGES"},{"caixa":"1665930578","pedido":"545061427","name":"GABRIEL BORGES"},{"caixa":"1665930861","pedido":"545127154","name":"GABRIEL BORGES"},{"caixa":"1666346012","pedido":"545164948","name":"GABRIEL BORGES"},{"caixa":"1666346179","pedido":"545238009","name":"GABRIEL BORGES"},{"caixa":"1666345768","pedido":"545075767","name":"GABRIEL BORGES"},{"caixa":"1666346055","pedido":"545197596","name":"GABRIEL BORGES"},{"caixa":"1666346411","pedido":"545276176","name":"GABRIEL BORGES"},{"caixa":"1666346357","pedido":"545267497","name":"GABRIEL BORGES"},{"caixa":"1666346292","pedido":"545255967","name":"GABRIEL BORGES"},{"caixa":"1666345962","pedido":"545160316","name":"GABRIEL BORGES"},{"caixa":"1666346020","pedido":"545172587","name":"GABRIEL BORGES"},{"caixa":"1666346233","pedido":"545249120","name":"GABRIEL BORGES"},{"caixa":"1666346438","pedido":"545277604","name":"GABRIEL BORGES"},{"caixa":"1666346373","pedido":"545272089","name":"GABRIEL BORGES"},{"caixa":"1666346390","pedido":"545275301","name":"GABRIEL BORGES"},{"caixa":"1666346128","pedido":"545217771","name":"GABRIEL BORGES"},{"caixa":"1666345873","pedido":"545141002","name":"GABRIEL BORGES"},{"caixa":"1666345920","pedido":"545159045","name":"GABRIEL BORGES"},{"caixa":"1666346322","pedido":"545259898","name":"GABRIEL BORGES"},{"caixa":"1666346454","pedido":"545278536","name":"GABRIEL BORGES"},{"caixa":"1666346217","pedido":"545247365","name":"GABRIEL BORGES"},{"caixa":"1666345750","pedido":"545066276","name":"GABRIEL BORGES"},{"caixa":"1666350249","pedido":"545153430","name":"GABRIEL BORGES"},{"caixa":"1666350559","pedido":"545272842","name":"GABRIEL BORGES"},{"caixa":"1666350451","pedido":"545252583","name":"GABRIEL BORGES"},{"caixa":"1666350176","pedido":"545086814","name":"GABRIEL BORGES"},{"caixa":"1666350435","pedido":"545249538","name":"GABRIEL BORGES"},{"caixa":"1666350362","pedido":"545199068","name":"GABRIEL BORGES"},{"caixa":"1666352489","pedido":"545277527","name":"GABRIEL BORGES"},{"caixa":"1666352330","pedido":"545244981","name":"GABRIEL BORGES"},{"caixa":"1666352497","pedido":"545278140","name":"GABRIEL BORGES"},{"caixa":"1666352063","pedido":"545151212","name":"GABRIEL BORGES"},{"caixa":"1666352080","pedido":"545157818","name":"GABRIEL BORGES"},{"caixa":"1666352284","pedido":"545233999","name":"GABRIEL BORGES"},{"caixa":"1667011588","pedido":"545476170","name":"GABRIEL BORGES"},{"caixa":"1667011294","pedido":"545407834","name":"GABRIEL BORGES"},{"caixa":"1667011332","pedido":"545438567","name":"GABRIEL BORGES"},{"caixa":"1667011286","pedido":"545406724","name":"GABRIEL BORGES"},{"caixa":"1667011421","pedido":"545453359","name":"GABRIEL BORGES"},{"caixa":"1667011359","pedido":"545443492","name":"GABRIEL BORGES"},{"caixa":"1667011340","pedido":"545441471","name":"GABRIEL BORGES"},{"caixa":"1667011456","pedido":"545454132","name":"GABRIEL BORGES"},{"caixa":"1667011561","pedido":"545475684","name":"GABRIEL BORGES"},{"caixa":"1667011260","pedido":"545403801","name":"GABRIEL BORGES"},{"caixa":"1667011227","pedido":"545351680","name":"GABRIEL BORGES"},{"caixa":"1667011308","pedido":"545417912","name":"GABRIEL BORGES"},{"caixa":"1667011316","pedido":"545436249","name":"GABRIEL BORGES"},{"caixa":"1667011324","pedido":"545437202","name":"GABRIEL BORGES"},{"caixa":"1667011278","pedido":"545404206","name":"GABRIEL BORGES"},{"caixa":"1667039792","pedido":"545484320","name":"GABRIEL BORGES"},{"caixa":"1667039741","pedido":"545480015","name":"GABRIEL BORGES"},{"caixa":"1667039733","pedido":"545477768","name":"GABRIEL BORGES"},{"caixa":"1667039717","pedido":"545476451","name":"GABRIEL BORGES"},{"caixa":"1667039695","pedido":"545474872","name":"GABRIEL BORGES"},{"caixa":"1667039687","pedido":"545468607","name":"GABRIEL BORGES"},{"caixa":"1667039679","pedido":"545467213","name":"GABRIEL BORGES"},{"caixa":"1667039660","pedido":"545464398","name":"GABRIEL BORGES"},{"caixa":"1667039644","pedido":"545462429","name":"GABRIEL BORGES"},{"caixa":"1667039636","pedido":"545460890","name":"GABRIEL BORGES"},{"caixa":"1667039628","pedido":"545460534","name":"GABRIEL BORGES"},{"caixa":"1666350532","pedido":"545269263","name":"GABRIEL SOUZA"},{"caixa":"1666350494","pedido":"545255468","name":"GABRIEL SOUZA"},{"caixa":"1666350346","pedido":"545180661","name":"GABRIEL SOUZA"},{"caixa":"1666350478","pedido":"545255108","name":"GABRIEL SOUZA"},{"caixa":"1666350419","pedido":"545232490","name":"GABRIEL SOUZA"},{"caixa":"1667027654","pedido":"545398248","name":"GABRIEL SOUZA"},{"caixa":"1667027735","pedido":"545440423","name":"GABRIEL SOUZA"},{"caixa":"1667027603","pedido":"545366598","name":"GABRIEL SOUZA"},{"caixa":"1667027530","pedido":"545327176","name":"GABRIEL SOUZA"},{"caixa":"1667027514","pedido":"545320850","name":"GABRIEL SOUZA"},{"caixa":"1667027468","pedido":"545172381","name":"GABRIEL SOUZA"},{"caixa":"1667027832","pedido":"545470469","name":"GABRIEL SOUZA"},{"caixa":"1667027689","pedido":"545404764","name":"GABRIEL SOUZA"},{"caixa":"1667027565","pedido":"545340290","name":"GABRIEL SOUZA"},{"caixa":"1667027573","pedido":"545355417","name":"GABRIEL SOUZA"},{"caixa":"1667027662","pedido":"545401591","name":"GABRIEL SOUZA"},{"caixa":"1667027670","pedido":"545402313","name":"GABRIEL SOUZA"},{"caixa":"1667027611","pedido":"545372788","name":"GABRIEL SOUZA"},{"caixa":"1667027620","pedido":"545375261","name":"GABRIEL SOUZA"},{"caixa":"1667027638","pedido":"545376093","name":"GABRIEL SOUZA"},{"caixa":"1667027840","pedido":"545478368","name":"GABRIEL SOUZA"},{"caixa":"1667027816","pedido":"545465929","name":"GABRIEL SOUZA"},{"caixa":"1667027824","pedido":"545467254","name":"GABRIEL SOUZA"},{"caixa":"1667027646","pedido":"545385287","name":"GABRIEL SOUZA"},{"caixa":"1667027794","pedido":"545459366","name":"GABRIEL SOUZA"},{"caixa":"1667027743","pedido":"545444667","name":"GABRIEL SOUZA"},{"caixa":"1665928956","pedido":"545053124","name":"GUSTAVO"},{"caixa":"1665928930","pedido":"545050310","name":"GUSTAVO"},{"caixa":"1665929200","pedido":"545116373","name":"GUSTAVO"},{"caixa":"1665929030","pedido":"545066604","name":"GUSTAVO"},{"caixa":"1665929162","pedido":"545101977","name":"GUSTAVO"},{"caixa":"1665929260","pedido":"545132825","name":"GUSTAVO"},{"caixa":"1665929227","pedido":"545120255","name":"GUSTAVO"},{"caixa":"1665929324","pedido":"545136426","name":"GUSTAVO"},{"caixa":"1665929340","pedido":"545139331","name":"GUSTAVO"},{"caixa":"1665929081","pedido":"545079376","name":"GUSTAVO"},{"caixa":"1665929090","pedido":"545094385","name":"GUSTAVO"},{"caixa":"1665929014","pedido":"545063777","name":"GUSTAVO"},{"caixa":"1665929197","pedido":"545115729","name":"GUSTAVO"},{"caixa":"1665929308","pedido":"545135422","name":"GUSTAVO"},{"caixa":"1665929243","pedido":"545128188","name":"GUSTAVO"},{"caixa":"1665929251","pedido":"545131939","name":"GUSTAVO"},{"caixa":"1665929278","pedido":"545133438","name":"GUSTAVO"},{"caixa":"1665929375","pedido":"545192130","name":"GUSTAVO"},{"caixa":"1665928921","pedido":"545049825","name":"GUSTAVO"},{"caixa":"1665928948","pedido":"545050758","name":"GUSTAVO"},{"caixa":"1665928972","pedido":"545053186","name":"GUSTAVO"},{"caixa":"1665929006","pedido":"545055037","name":"GUSTAVO"},{"caixa":"1665929022","pedido":"545066144","name":"GUSTAVO"},{"caixa":"1665929057","pedido":"545068053","name":"GUSTAVO"},{"caixa":"1665929170","pedido":"545114117","name":"GUSTAVO"},{"caixa":"1665929189","pedido":"545115150","name":"GUSTAVO"},{"caixa":"1665929219","pedido":"545117406","name":"GUSTAVO"},{"caixa":"1665929235","pedido":"545126778","name":"GUSTAVO"},{"caixa":"1665929359","pedido":"545142575","name":"GUSTAVO"},{"caixa":"1665929111","pedido":"545094872","name":"GUSTAVO"},{"caixa":"1665929120","pedido":"545095490","name":"GUSTAVO"},{"caixa":"1665929294","pedido":"545134410","name":"GUSTAVO"},{"caixa":"1666346306","pedido":"545256949","name":"GUSTAVO"},{"caixa":"1666346187","pedido":"545245353","name":"GUSTAVO"},{"caixa":"1666346063","pedido":"545207857","name":"GUSTAVO"},{"caixa":"1666345733","pedido":"545056150","name":"GUSTAVO"},{"caixa":"1666346420","pedido":"545277115","name":"GUSTAVO"},{"caixa":"1666346349","pedido":"545267444","name":"GUSTAVO"},{"caixa":"1666346098","pedido":"545214139","name":"GUSTAVO"},{"caixa":"1666345881","pedido":"545155988","name":"GUSTAVO"},{"caixa":"1666346330","pedido":"545266959","name":"GUSTAVO"},{"caixa":"1666346268","pedido":"545249232","name":"GUSTAVO"},{"caixa":"1666346365","pedido":"545270011","name":"GUSTAVO"},{"caixa":"1666346462","pedido":"545278891","name":"GUSTAVO"},{"caixa":"1666346284","pedido":"545252555","name":"GUSTAVO"},{"caixa":"1666346209","pedido":"545246992","name":"GUSTAVO"},{"caixa":"1666345814","pedido":"545078892","name":"GUSTAVO"},{"caixa":"1666346314","pedido":"545258940","name":"GUSTAVO"},{"caixa":"1666345890","pedido":"545158080","name":"GUSTAVO"},{"caixa":"1666346403","pedido":"545275964","name":"GUSTAVO"},{"caixa":"1666346047","pedido":"545175317","name":"GUSTAVO"},{"caixa":"1666345857","pedido":"545089460","name":"GUSTAVO"},{"caixa":"1666348660","pedido":"545261058","name":"GUSTAVO"},{"caixa":"1666348635","pedido":"545258430","name":"GUSTAVO"},{"caixa":"1666348465","pedido":"545162199","name":"GUSTAVO"},{"caixa":"1666348392","pedido":"545131162","name":"GUSTAVO"},{"caixa":"1666348341","pedido":"545111664","name":"GUSTAVO"},{"caixa":"1666348260","pedido":"545052523","name":"GUSTAVO"},{"caixa":"1666348473","pedido":"545166850","name":"GUSTAVO"},{"caixa":"1666348724","pedido":"545274253","name":"GUSTAVO"},{"caixa":"1666348481","pedido":"545174099","name":"GUSTAVO"},{"caixa":"1666348538","pedido":"545177747","name":"GUSTAVO"},{"caixa":"1666348708","pedido":"545272175","name":"GUSTAVO"},{"caixa":"1666350354","pedido":"545198616","name":"GUSTAVO"},{"caixa":"1666350320","pedido":"545176111","name":"GUSTAVO"},{"caixa":"1666350389","pedido":"545201593","name":"GUSTAVO"},{"caixa":"1666350575","pedido":"545279180","name":"GUSTAVO"},{"caixa":"1666350141","pedido":"545057108","name":"GUSTAVO"},{"caixa":"1666350311","pedido":"545165662","name":"GUSTAVO"},{"caixa":"1666350281","pedido":"545154258","name":"GUSTAVO"},{"caixa":"1666350133","pedido":"545049577","name":"GUSTAVO"},{"caixa":"1666350567","pedido":"545277153","name":"GUSTAVO"},{"caixa":"1666350540","pedido":"545269418","name":"GUSTAVO"},{"caixa":"1666350214","pedido":"545144244","name":"GUSTAVO"},{"caixa":"1666352268","pedido":"545211388","name":"GUSTAVO"},{"caixa":"1666352144","pedido":"545169306","name":"GUSTAVO"},{"caixa":"1666351938","pedido":"545057908","name":"GUSTAVO"},{"caixa":"1666352403","pedido":"545258001","name":"GUSTAVO"},{"caixa":"1666352365","pedido":"545252351","name":"GUSTAVO"},{"caixa":"1666352136","pedido":"545162524","name":"GUSTAVO"},{"caixa":"1667015230","pedido":"545357870","name":"HENRIQUE"},{"caixa":"1667015508","pedido":"545473642","name":"HENRIQUE"},{"caixa":"1667014960","pedido":"545285635","name":"HENRIQUE"},{"caixa":"1667015168","pedido":"545349532","name":"HENRIQUE"},{"caixa":"1667015265","pedido":"545369460","name":"HENRIQUE"},{"caixa":"1667015036","pedido":"545291925","name":"HENRIQUE"},{"caixa":"1667015060","pedido":"545310177","name":"HENRIQUE"},{"caixa":"1667015095","pedido":"545320932","name":"HENRIQUE"},{"caixa":"1667015184","pedido":"545353393","name":"HENRIQUE"},{"caixa":"1667015214","pedido":"545354719","name":"HENRIQUE"},{"caixa":"1667015273","pedido":"545377437","name":"HENRIQUE"},{"caixa":"1667015303","pedido":"545404015","name":"HENRIQUE"},{"caixa":"1667015320","pedido":"545405848","name":"HENRIQUE"},{"caixa":"1667015354","pedido":"545441053","name":"HENRIQUE"},{"caixa":"1667015400","pedido":"545459280","name":"HENRIQUE"},{"caixa":"1667015486","pedido":"545473116","name":"HENRIQUE"},{"caixa":"1667015591","pedido":"545483179","name":"HENRIQUE"},{"caixa":"1667015567","pedido":"545479082","name":"HENRIQUE"},{"caixa":"1667015540","pedido":"545473855","name":"HENRIQUE"},{"caixa":"1667015524","pedido":"545473725","name":"HENRIQUE"},{"caixa":"1667015451","pedido":"545464092","name":"HENRIQUE"},{"caixa":"1667014935","pedido":"545282007","name":"HENRIQUE"},{"caixa":"1667014986","pedido":"545287491","name":"HENRIQUE"},{"caixa":"1667015010","pedido":"545291463","name":"HENRIQUE"},{"caixa":"1667015052","pedido":"545292245","name":"HENRIQUE"},{"caixa":"1667015087","pedido":"545316056","name":"HENRIQUE"},{"caixa":"1667015109","pedido":"545321893","name":"HENRIQUE"},{"caixa":"1667015125","pedido":"545341862","name":"HENRIQUE"},{"caixa":"1667015133","pedido":"545345883","name":"HENRIQUE"},{"caixa":"1667015141","pedido":"545348756","name":"HENRIQUE"},{"caixa":"1667015206","pedido":"545353909","name":"HENRIQUE"},{"caixa":"1667015249","pedido":"545365146","name":"HENRIQUE"},{"caixa":"1667015257","pedido":"545369363","name":"HENRIQUE"},{"caixa":"1667015281","pedido":"545377582","name":"HENRIQUE"},{"caixa":"1667015290","pedido":"545393520","name":"HENRIQUE"},{"caixa":"1667015435","pedido":"545462877","name":"HENRIQUE"},{"caixa":"1667015427","pedido":"545459398","name":"HENRIQUE"},{"caixa":"1667015397","pedido":"545456013","name":"HENRIQUE"},{"caixa":"1667015362","pedido":"545450226","name":"HENRIQUE"},{"caixa":"1667015338","pedido":"545432153","name":"HENRIQUE"},{"caixa":"1667022407","pedido":"545371993","name":"HENRIQUE"},{"caixa":"1667022660","pedido":"545451740","name":"HENRIQUE"},{"caixa":"1667022741","pedido":"545462317","name":"HENRIQUE"},{"caixa":"1667022580","pedido":"545435516","name":"HENRIQUE"},{"caixa":"1667022695","pedido":"545455693","name":"HENRIQUE"},{"caixa":"1667022709","pedido":"545459902","name":"HENRIQUE"},{"caixa":"1667022466","pedido":"545406266","name":"HENRIQUE"},{"caixa":"1667022768","pedido":"545463912","name":"HENRIQUE"},{"caixa":"1667022814","pedido":"545476948","name":"HENRIQUE"},{"caixa":"1667022628","pedido":"545447071","name":"HENRIQUE"},{"caixa":"1667022342","pedido":"545343754","name":"HENRIQUE"},{"caixa":"1667022490","pedido":"545415651","name":"HENRIQUE"},{"caixa":"1667022482","pedido":"545411566","name":"HENRIQUE"},{"caixa":"1667022245","pedido":"545287762","name":"HENRIQUE"},{"caixa":"1667022652","pedido":"545451294","name":"HENRIQUE"},{"caixa":"1667022806","pedido":"545474295","name":"HENRIQUE"},{"caixa":"1667022270","pedido":"545291755","name":"HENRIQUE"},{"caixa":"1667022385","pedido":"545367409","name":"HENRIQUE"},{"caixa":"1667022717","pedido":"545460248","name":"HENRIQUE"},{"caixa":"1667022725","pedido":"545462037","name":"HENRIQUE"},{"caixa":"1667022288","pedido":"545292827","name":"HENRIQUE"},{"caixa":"1667022300","pedido":"545297956","name":"HENRIQUE"},{"caixa":"1667022318","pedido":"545317684","name":"HENRIQUE"},{"caixa":"1667022601","pedido":"545442231","name":"HENRIQUE"},{"caixa":"1667022547","pedido":"545431440","name":"HENRIQUE"},{"caixa":"1667022458","pedido":"545405944","name":"HENRIQUE"},{"caixa":"1667022334","pedido":"545335976","name":"HENRIQUE"},{"caixa":"1667022520","pedido":"545431048","name":"HENRIQUE"},{"caixa":"1667022636","pedido":"545450349","name":"HENRIQUE"},{"caixa":"1667022598","pedido":"545437171","name":"HENRIQUE"},{"caixa":"1667022822","pedido":"545478397","name":"HENRIQUE"},{"caixa":"1667022512","pedido":"545428535","name":"HENRIQUE"},{"caixa":"1667022415","pedido":"545382209","name":"HENRIQUE"},{"caixa":"1667022784","pedido":"545465052","name":"HENRIQUE"},{"caixa":"1667022555","pedido":"545432774","name":"HENRIQUE"},{"caixa":"1667022687","pedido":"545452115","name":"HENRIQUE"},{"caixa":"1667022563","pedido":"545433220","name":"HENRIQUE"},{"caixa":"1667022431","pedido":"545398075","name":"HENRIQUE"},{"caixa":"1667022440","pedido":"545400479","name":"HENRIQUE"},{"caixa":"1667022369","pedido":"545355177","name":"HENRIQUE"},{"caixa":"1665924969","pedido":"545138088","name":"LEONARDO ROCHA"},{"caixa":"1665924799","pedido":"545100248","name":"LEONARDO ROCHA"},{"caixa":"1665924578","pedido":"545054125","name":"LEONARDO ROCHA"},{"caixa":"1665924659","pedido":"545059406","name":"LEONARDO ROCHA"},{"caixa":"1665924764","pedido":"545085610","name":"LEONARDO ROCHA"},{"caixa":"1665924446","pedido":"545049223","name":"LEONARDO ROCHA"},{"caixa":"1665924462","pedido":"545049563","name":"LEONARDO ROCHA"},{"caixa":"1665924748","pedido":"545080242","name":"LEONARDO ROCHA"},{"caixa":"1665924756","pedido":"545084585","name":"LEONARDO ROCHA"},{"caixa":"1665924802","pedido":"545100591","name":"LEONARDO ROCHA"},{"caixa":"1665924810","pedido":"545100771","name":"LEONARDO ROCHA"},{"caixa":"1665924829","pedido":"545101117","name":"LEONARDO ROCHA"},{"caixa":"1665924837","pedido":"545101963","name":"LEONARDO ROCHA"},{"caixa":"1665924845","pedido":"545110276","name":"LEONARDO ROCHA"},{"caixa":"1665924780","pedido":"545095627","name":"LEONARDO ROCHA"},{"caixa":"1665924691","pedido":"545068944","name":"LEONARDO ROCHA"},{"caixa":"1665924551","pedido":"545052982","name":"LEONARDO ROCHA"},{"caixa":"1665924497","pedido":"545050007","name":"LEONARDO ROCHA"},{"caixa":"1665924500","pedido":"545050380","name":"LEONARDO ROCHA"},{"caixa":"1665924977","pedido":"545179357","name":"LEONARDO ROCHA"},{"caixa":"1665924527","pedido":"545052150","name":"LEONARDO ROCHA"},{"caixa":"1665924594","pedido":"545057531","name":"LEONARDO ROCHA"},{"caixa":"1665924616","pedido":"545057641","name":"LEONARDO ROCHA"},{"caixa":"1665924632","pedido":"545058713","name":"LEONARDO ROCHA"},{"caixa":"1665924861","pedido":"545116763","name":"LEONARDO ROCHA"},{"caixa":"1665924870","pedido":"545118742","name":"LEONARDO ROCHA"},{"caixa":"1665924888","pedido":"545120320","name":"LEONARDO ROCHA"},{"caixa":"1665924896","pedido":"545123984","name":"LEONARDO ROCHA"},{"caixa":"1665924918","pedido":"545132104","name":"LEONARDO ROCHA"},{"caixa":"1665924942","pedido":"545134304","name":"LEONARDO ROCHA"},{"caixa":"1665924950","pedido":"545134530","name":"LEONARDO ROCHA"},{"caixa":"1665924640","pedido":"545059344","name":"LEONARDO ROCHA"},{"caixa":"1665924667","pedido":"545062198","name":"LEONARDO ROCHA"},{"caixa":"1665924675","pedido":"545062372","name":"LEONARDO ROCHA"},{"caixa":"1665924683","pedido":"545064021","name":"LEONARDO ROCHA"},{"caixa":"1665924730","pedido":"545073623","name":"LEONARDO ROCHA"},{"caixa":"1665924713","pedido":"545072898","name":"LEONARDO ROCHA"},{"caixa":"1665924705","pedido":"545071473","name":"LEONARDO ROCHA"},{"caixa":"1665924772","pedido":"545091149","name":"LEONARDO ROCHA"},{"caixa":"1665924853","pedido":"545110687","name":"LEONARDO ROCHA"},{"caixa":"1666348627","pedido":"545255478","name":"LEONARDO ROCHA"},{"caixa":"1666348570","pedido":"545204136","name":"LEONARDO ROCHA"},{"caixa":"1666348589","pedido":"545247922","name":"LEONARDO ROCHA"},{"caixa":"1666348597","pedido":"545250707","name":"LEONARDO ROCHA"},{"caixa":"1666348600","pedido":"545250894","name":"LEONARDO ROCHA"},{"caixa":"1666348309","pedido":"545091375","name":"LEONARDO ROCHA"},{"caixa":"1666348317","pedido":"545092049","name":"LEONARDO ROCHA"},{"caixa":"1666348554","pedido":"545183226","name":"LEONARDO ROCHA"},{"caixa":"1666348694","pedido":"545270812","name":"LEONARDO ROCHA"},{"caixa":"1666348643","pedido":"545258844","name":"LEONARDO ROCHA"},{"caixa":"1666348651","pedido":"545258987","name":"LEONARDO ROCHA"},{"caixa":"1666348619","pedido":"545251022","name":"LEONARDO ROCHA"},{"caixa":"1666348457","pedido":"545159611","name":"LEONARDO ROCHA"},{"caixa":"1667027751","pedido":"545444771","name":"LEONARDO ROCHA"},{"caixa":"1667027760","pedido":"545445242","name":"LEONARDO ROCHA"},{"caixa":"1667027778","pedido":"545454318","name":"LEONARDO ROCHA"},{"caixa":"1667027492","pedido":"545295881","name":"LEONARDO ROCHA"},{"caixa":"1667027549","pedido":"545328827","name":"LEONARDO ROCHA"},{"caixa":"1667027557","pedido":"545329519","name":"LEONARDO ROCHA"},{"caixa":"1667027484","pedido":"545291585","name":"LEONARDO ROCHA"},{"caixa":"1667027697","pedido":"545414705","name":"LEONARDO ROCHA"},{"caixa":"1667027700","pedido":"545418211","name":"LEONARDO ROCHA"},{"caixa":"1667027719","pedido":"545430574","name":"LEONARDO ROCHA"},{"caixa":"1667027727","pedido":"545435202","name":"LEONARDO ROCHA"},{"caixa":"1667027808","pedido":"545459716","name":"LEONARDO ROCHA"},{"caixa":"1667027590","pedido":"545356555","name":"LEONARDO ROCHA"},{"caixa":"1667027581","pedido":"545356091","name":"LEONARDO ROCHA"},{"caixa":"1667027859","pedido":"545478830","name":"LEONARDO ROCHA"},{"caixa":"1667027522","pedido":"545326078","name":"LEONARDO ROCHA"},{"caixa":"1667027786","pedido":"545457518","name":"LEONARDO ROCHA"},{"caixa":"1667027476","pedido":"545290505","name":"LEONARDO ROCHA"},{"caixa":"1667027506","pedido":"545296355","name":"LEONARDO ROCHA"},{"caixa":"1666330736","pedido":"545238649","name":"LUCAS CONDE"},{"caixa":"1666330094","pedido":"545050169","name":"LUCAS CONDE"},{"caixa":"1666330191","pedido":"545147901","name":"LUCAS CONDE"},{"caixa":"1666330825","pedido":"545249266","name":"LUCAS CONDE"},{"caixa":"1666330884","pedido":"545256968","name":"LUCAS CONDE"},{"caixa":"1666331007","pedido":"545276634","name":"LUCAS CONDE"},{"caixa":"1666330752","pedido":"545241170","name":"LUCAS CONDE"},{"caixa":"1666330396","pedido":"545165630","name":"LUCAS CONDE"},{"caixa":"1666330442","pedido":"545179318","name":"LUCAS CONDE"},{"caixa":"1666330515","pedido":"545197874","name":"LUCAS CONDE"},{"caixa":"1666330698","pedido":"545235852","name":"LUCAS CONDE"},{"caixa":"1666330558","pedido":"545209327","name":"LUCAS CONDE"},{"caixa":"1666330574","pedido":"545211350","name":"LUCAS CONDE"},{"caixa":"1666330205","pedido":"545152949","name":"LUCAS CONDE"},{"caixa":"1666330973","pedido":"545267026","name":"LUCAS CONDE"},{"caixa":"1666330248","pedido":"545160365","name":"LUCAS CONDE"},{"caixa":"1666330108","pedido":"545089691","name":"LUCAS CONDE"},{"caixa":"1666330116","pedido":"545101606","name":"LUCAS CONDE"},{"caixa":"1666330132","pedido":"545122842","name":"LUCAS CONDE"},{"caixa":"1666330140","pedido":"545124326","name":"LUCAS CONDE"},{"caixa":"1665927976","pedido":"545110726","name":"LUCAS CONDE"},{"caixa":"1665927852","pedido":"545061058","name":"LUCAS CONDE"},{"caixa":"1665927860","pedido":"545061762","name":"LUCAS CONDE"},{"caixa":"1665928158","pedido":"545164664","name":"LUCAS CONDE"},{"caixa":"1665927941","pedido":"545095308","name":"LUCAS CONDE"},{"caixa":"1665927780","pedido":"545053569","name":"LUCAS CONDE"},{"caixa":"1665928000","pedido":"545117905","name":"LUCAS CONDE"},{"caixa":"1665928166","pedido":"545173771","name":"LUCAS CONDE"},{"caixa":"1665928174","pedido":"545176561","name":"LUCAS CONDE"},{"caixa":"1665927828","pedido":"545058442","name":"LUCAS CONDE"},{"caixa":"1665927836","pedido":"545058592","name":"LUCAS CONDE"},{"caixa":"1665928115","pedido":"545134722","name":"LUCAS CONDE"},{"caixa":"1665928123","pedido":"545137684","name":"LUCAS CONDE"},{"caixa":"1665928026","pedido":"545122369","name":"LUCAS CONDE"},{"caixa":"1665927801","pedido":"545054710","name":"LUCAS CONDE"},{"caixa":"1665927763","pedido":"545049694","name":"LUCAS CONDE"},{"caixa":"1665928042","pedido":"545123741","name":"LUCAS CONDE"},{"caixa":"1665927895","pedido":"545083582","name":"LUCAS CONDE"},{"caixa":"1665927917","pedido":"545085791","name":"LUCAS CONDE"},{"caixa":"1665927747","pedido":"545049206","name":"LUCAS CONDE"},{"caixa":"1665927879","pedido":"545061863","name":"LUCAS CONDE"},{"caixa":"1665928131","pedido":"545141119","name":"LUCAS CONDE"},{"caixa":"1665928140","pedido":"545164298","name":"LUCAS CONDE"},{"caixa":"1665928069","pedido":"545126709","name":"LUCAS CONDE"},{"caixa":"1665928077","pedido":"545131387","name":"LUCAS CONDE"},{"caixa":"1665928018","pedido":"545119631","name":"LUCAS CONDE"},{"caixa":"1665927887","pedido":"545075897","name":"LUCAS CONDE"},{"caixa":"1665927950","pedido":"545099470","name":"LUCAS CONDE"},{"caixa":"1665927968","pedido":"545101707","name":"LUCAS CONDE"},{"caixa":"1665927810","pedido":"545054738","name":"LUCAS CONDE"},{"caixa":"1665927933","pedido":"545086239","name":"LUCAS CONDE"},{"caixa":"1665927844","pedido":"545059387","name":"LUCAS CONDE"},{"caixa":"1665927755","pedido":"545049646","name":"LUCAS CONDE"},{"caixa":"1665927771","pedido":"545052857","name":"LUCAS CONDE"},{"caixa":"1665927798","pedido":"545053599","name":"LUCAS CONDE"},{"caixa":"1665927984","pedido":"545114743","name":"LUCAS CONDE"},{"caixa":"1665928034","pedido":"545122949","name":"LUCAS CONDE"},{"caixa":"1665928050","pedido":"545124228","name":"LUCAS CONDE"},{"caixa":"1665928085","pedido":"545131397","name":"LUCAS CONDE"},{"caixa":"1665928093","pedido":"545131497","name":"LUCAS CONDE"},{"caixa":"1666351903","pedido":"545054066","name":"LUCAS CONDE"},{"caixa":"1666351954","pedido":"545058402","name":"LUCAS CONDE"},{"caixa":"1666352470","pedido":"545274824","name":"LUCAS CONDE"},{"caixa":"1666352314","pedido":"545238785","name":"LUCAS CONDE"},{"caixa":"1666351881","pedido":"545052517","name":"LUCAS CONDE"},{"caixa":"1666352233","pedido":"545195066","name":"LUCAS CONDE"},{"caixa":"1666350222","pedido":"545144355","name":"LUCAS OLIVEIRA"},{"caixa":"1666350192","pedido":"545142735","name":"LUCAS OLIVEIRA"},{"caixa":"1666350397","pedido":"545212074","name":"LUCAS OLIVEIRA"},{"caixa":"1666350290","pedido":"545154293","name":"LUCAS OLIVEIRA"},{"caixa":"1666350168","pedido":"545078908","name":"LUCAS OLIVEIRA"},{"caixa":"1666350150","pedido":"545063193","name":"LUCAS OLIVEIRA"},{"caixa":"1666350516","pedido":"545260102","name":"LUCAS OLIVEIRA"},{"caixa":"1666350206","pedido":"545143564","name":"LUCAS OLIVEIRA"},{"caixa":"1666350400","pedido":"545221203","name":"LUCAS OLIVEIRA"},{"caixa":"1666350524","pedido":"545266145","name":"LUCAS OLIVEIRA"},{"caixa":"1666350184","pedido":"545142733","name":"LUCAS OLIVEIRA"},{"caixa":"1666350303","pedido":"545165165","name":"LUCAS OLIVEIRA"},{"caixa":"1667001639","pedido":"545411281","name":"LUCAS OLIVEIRA"},{"caixa":"1667001485","pedido":"545300908","name":"LUCAS OLIVEIRA"},{"caixa":"1667001752","pedido":"545466649","name":"LUCAS OLIVEIRA"},{"caixa":"1667001566","pedido":"545357620","name":"LUCAS OLIVEIRA"},{"caixa":"1667001604","pedido":"545394153","name":"LUCAS OLIVEIRA"},{"caixa":"1667001744","pedido":"545460614","name":"LUCAS OLIVEIRA"},{"caixa":"1667001620","pedido":"545405983","name":"LUCAS OLIVEIRA"},{"caixa":"1667001590","pedido":"545390510","name":"LUCAS OLIVEIRA"},{"caixa":"1667001531","pedido":"545354783","name":"LUCAS OLIVEIRA"},{"caixa":"1667001647","pedido":"545414643","name":"LUCAS OLIVEIRA"}];
    return this.runLancamentosWrite(async()=>{
      const identity=confirmationIdentity('administrative-673',expected,'admin_20261204_lista_673_v1');
      const prior=await readContingencia(identity);
      if(prior){console.info('[Contingência] lista 673 já aplicada:',JSON.stringify({novas:prior.rows.length,replayed:true}));return prior.response;}
      const now=new Date().toISOString(),base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      const additions:Lancamento[]=[],replacements:Array<{original:Lancamento;next:Lancamento}>=[];
      const conflicts:Array<{caixa:string;motivo:string}>=[];let existing=0;
      const norm=(n:string)=>n.trim().toUpperCase()==='CONDE'?'LUCAS CONDE':n.trim().toUpperCase();
      for(const entry of expected){
        const operators=this.data.separadores.filter(s=>norm(s.nome)===entry.name&&(s.ativo||entry.name==='DAIANE TEREZA'));
        if(operators.length!==1){conflicts.push({caixa:entry.caixa,motivo:'Cadastro divergente'});continue;}
        const sep=operators[0],hits=this.data.lancamentos.filter(r=>r.caixa===entry.caixa),box=base.get(entry.caixa);
        if(hits.length>1||this.data.lancamentos.some(r=>r.caixa!==entry.caixa&&(areCodesMatching(r.pedido,entry.pedido)||areCodesMatching(r.caixa,entry.pedido)||areCodesMatching(r.pedido,entry.caixa)))){
          conflicts.push({caixa:entry.caixa,motivo:'Pedido ou caixa já utilizados'});continue;
        }
        if(box&&box.pedido!==entry.pedido){conflicts.push({caixa:entry.caixa,motivo:'Pedido divergente na Base Geral'});continue;}
        const valid=Boolean(box&&Number.isSafeInteger(box.itens)&&box.itens>0);
        const observation=valid?'Registro administrativo conciliado pela Base Geral.':'Provisório: número do pedido informado; aguardando confirmação dos materiais.';
        const current=hits[0];
        if(current){
          existing++;
          if(current.separador_id!==sep.id||getSaoPauloDateStr(Date.parse(current.data))!=='2026-12-04'||(current.pedido&&current.pedido!==entry.pedido)){
            conflicts.push({caixa:entry.caixa,motivo:'Lançamento anterior divergente'});continue;
          }
          if(current.pedidoPendente&&current.itens===0&&(!current.pedido||valid)){
            const next:Lancamento={...current,pedido:entry.pedido,itens:valid?box!.itens:0,pedidoPendente:!valid,observacoes:observation,updatedAt:now};
            replacements.push({original:current,next});
          }
        }else{
          additions.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido:entry.pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:observation,createdAt:now});
        }
      }
      console.info('[Contingência] conferência 673:',JSON.stringify({solicitadas:expected.length,existentes:existing,novas:additions.length,complementos:replacements.length,conflitos:conflicts}));
      if(conflicts.length||existing!==582||additions.length!==91)throw new Error('Lista diverge do histórico; nenhuma alteração aplicada.');
      const saved=await reconciliarDiario673(identity,additions,replacements);
      if(!saved.replayed){
        const map=new Map(replacements.map(p=>[p.next.id,p.next]));
        this.data.lancamentos=this.data.lancamentos.map(row=>map.get(row.id)||row);
        this.pendingLancamentosCount+=additions.length;
        await this.publishConfirmedLancamentos([...additions,...replacements.map(p=>p.next)],[],true);
      }
      console.info('[Contingência] lista 673 confirmada:',JSON.stringify({novas:saved.inserted,complementadas:saved.updated,provisoriasNovas:additions.filter(r=>r.pedidoPendente).length,materiaisNovos:additions.reduce((n,r)=>n+r.itens,0)+replacements.reduce((n,p)=>n+p.next.itens-p.original.itens,0),replayed:saved.replayed}));
      return saved;
    });
  }

  private async registrarAdicional55(inputRows: unknown) {
    const expected=[{"caixa":"1667011227","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011260","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011278","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011286","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011294","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011308","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011316","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011324","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011332","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011340","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011359","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011421","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011456","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011561","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667011588","pedido":"","name":"GABRIEL BORGES"},{"caixa":"1667027468","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027476","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027484","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027492","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027506","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027514","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027522","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027530","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027549","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027557","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027565","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027573","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027581","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027590","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027603","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027611","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027620","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027638","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027646","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027654","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027662","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027670","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027689","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027697","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027700","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027719","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027727","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027735","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027743","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027751","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027760","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027778","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027786","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027794","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027808","pedido":"","name":"LEONARDO ROCHA"},{"caixa":"1667027816","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027824","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027832","pedido":"","name":"GABRIEL SOUZA"},{"caixa":"1667027840","pedido":"545478368","name":"GABRIEL SOUZA"},{"caixa":"1667027859","pedido":"545478830","name":"LEONARDO ROCHA"}];
    if(!Array.isArray(inputRows)||JSON.stringify(inputRows)!==JSON.stringify(expected)) throw new Error('Lista administrativa divergente.');
    return this.runLancamentosWrite(async()=>{
      const names=['GABRIEL BORGES','GABRIEL SOUZA','LEONARDO ROCHA'];
      const operators=new Map<string,Separador>();
      for(const name of names){
        const matches=this.data.separadores.filter(s=>s.ativo&&s.nome.trim().toUpperCase()===name);
        if(matches.length!==1) throw new Error('Cadastro não confirmado: '+name);
        operators.set(name,matches[0]);
      }
      const identity=confirmationIdentity('administrative-55', {rows:expected,operators:names.map(n=>operators.get(n)!.id)}, 'admin_20261204_adicional_55_v1');
      const prior=await readContingencia(identity);
      if(prior){
        this.aplicarContingencia(prior);
        await this.publishConfirmedLancamentos(prior.rows,prior.tempos,true);
        console.info('[Contingência] adicional 55:',JSON.stringify({solicitadas:55,inseridas:0,confirmadas:prior.rows.length,provisorias:prior.rows.filter(r=>r.pedidoPendente).length,replayed:true}));
        return prior.response;
      }
      const now=new Date().toISOString();
      const rows:Lancamento[]=[];
      const rejectedDuplicates:Array<{caixa:string;pedido:string;motivo:string}>=[];
      const conflicts:string[]=[];
      // Use the recovered base exclusively: remote reads exhausted the daily quota.
      const base=new Map(this.getCaixasBase().map(box=>[box.caixa,box]));
      for(const entry of expected){
        const sep=operators.get(entry.name)!;
        const box=base.get(entry.caixa);
        if(box && (box.caixa!==entry.caixa || (entry.pedido && box.pedido!==entry.pedido))){conflicts.push(entry.caixa);continue;}
        const valid=Boolean(box&&/^\d{9}$/.test(box.pedido)&&Number.isSafeInteger(box.itens)&&box.itens>0);
        const pedido=valid?box!.pedido:entry.pedido;
        const existing=this.findDuplicateLancamento(entry.caixa,pedido);
        if(existing || rows.some(r=>areCodesMatching(r.caixa,entry.caixa)||areCodesMatching(r.pedido,pedido)||areCodesMatching(r.caixa,pedido)||areCodesMatching(r.pedido,entry.caixa))){
          rejectedDuplicates.push({caixa:entry.caixa,pedido,motivo:'Registro original mantido.'});continue;
        }
        rows.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa:entry.caixa,pedido,itens:valid?box!.itens:0,...(!valid?{pedidoPendente:true}:{}),autor:'Importação administrativa (contingência)',autor_email:'',observacoes:valid?'Registro administrativo de lista informada pelo responsável.':pedido?'Provisório: número do pedido informado; aguardando confirmação da base e materiais.':'Provisório: aguardando número do pedido e materiais.',createdAt:now});
      }
      const response={lancamentos:rows,totalInserted:rows.length,duplicatesCount:rejectedDuplicates.length,rejectedDuplicates,conflicts};
      const saved=await commitContingencia(identity,rows,response,[]);
      this.pendingLancamentosCount+=saved.rows.length;
      await this.publishConfirmedLancamentos(saved.rows,[],true);
      console.info('[Contingência] adicional 55:',JSON.stringify({solicitadas:55,inseridas:saved.rows.length,confirmadas:saved.rows.length,duplicadas:rejectedDuplicates.length,conflitos:conflicts,provisorias:saved.rows.filter(r=>r.pedidoPendente).length,itens:saved.rows.reduce((n,r)=>n+r.itens,0),porSeparador:Object.fromEntries(names.map(name=>[name,saved.rows.filter(r=>r.separador_id===operators.get(name)!.id).length])),replayed:false}));
      return saved.response;
    });
  }

  private async registrarLucasProvisorios(caixas: unknown) {
    const expected=["1667001485","1667001493","1667001515","1667001523","1667001531","1667001566","1667001574","1667001582","1667001590","1667001604","1667001612","1667001620","1667001639","1667001647","1667001655","1667001671","1667001701","1667001710","1667001728","1667001744","1667001752"];
    if(!Array.isArray(caixas)||JSON.stringify([...caixas].sort())!==JSON.stringify(expected)) throw new Error('Lista provisória divergente.');
    return this.runLancamentosWrite(async()=>{
      const operators=this.data.separadores.filter(s=>s.ativo&&s.nome.trim().toUpperCase()==='LUCAS OLIVEIRA');
      if(operators.length!==1) throw new Error('Cadastro de Lucas Oliveira não confirmado.');
      const sep=operators[0];
      const identity=confirmationIdentity('provisional-boxes',{caixas:expected,operador:sep.id},'admin_20261204_lucas_provisorios_21_v1');
      const receipt=await readContingencia(identity);
      if(receipt) {
        this.aplicarContingencia(receipt);
        await this.publishConfirmedLancamentos(receipt.rows,[],true);
        console.info('[Contingência] Lucas provisórios:',JSON.stringify({solicitadas:21,inseridas:0,confirmadas:receipt.rows.length,replayed:true}));
        return receipt.response;
      }
      const now=new Date().toISOString();
      const rows:Lancamento[]=[];
      const duplicates:string[]=[];
      for(const caixa of expected) {
        const existing=this.findDuplicateLancamento(caixa);
        if(existing) { duplicates.push(caixa); continue; }
        rows.push({id:'lanc_'+randomUUID(),data:now,separador_id:sep.id,separador_nome:sep.nome,caixa,pedido:'',itens:0,pedidoPendente:true,autor:'Importação administrativa (contingência)',autor_email:'',observacoes:'Provisório: aguardando número do pedido e quantidade de materiais.',createdAt:now});
      }
      const response={lancamentos:rows,totalInserted:rows.length,duplicatesCount:duplicates.length,rejectedDuplicates:duplicates.map(caixa=>({caixa,pedido:'',motivo:'Caixa já lançada; registro original mantido.'}))};
      const saved=await commitContingencia(identity,rows,response,[]);
      this.pendingLancamentosCount+=saved.rows.length;
      await this.publishConfirmedLancamentos(saved.rows,[],true);
      console.info('[Contingência] Lucas provisórios:',JSON.stringify({solicitadas:21,inseridas:saved.rows.length,confirmadas:saved.rows.length,duplicadas:duplicates.length,itens:0,replayed:false}));
      return saved.response;
    });
  }

  // Durable acknowledgements are written only after the Firebase transaction
  // succeeds. A corrected receipt gets a new digest and is checked again.
  public async espelharDiarioNoFirebase() {
    this.requireLancamentosReady();
    if(firebasePrimaryTarget())return {total:0,confirmados:0,gravados:0,pendentes:0,falhas:0,legacy:false};
    if(this.hasIncompleteHistory()||process.env.REDIS_PRIMARY_TEMPORARY==='true'||process.env.FIRESTORE_INCREMENTAL_SYNC_AUTHORIZED!=='true')return;
    // Firestore daily quota resets at midnight Pacific time (05:00 in São
    // Paulo on 12 Dec 2026). Keep the incident-day journal intact.
    if(Date.now()<Date.parse('2026-12-12T09:00:00Z'))return;
    const redis=getRedisClient();
    if(!redis)throw new Error('Upstash indisponível para controlar espelhamento.');
    const key='upstash:lancamentos:firebase_mirror_ack:v1';
    const cooldown='upstash:lancamentos:firebase_mirror_quota:v1';
    const lock='upstash:lancamentos:firebase_mirror_lock:v1';
    if(Date.now()<this.mirrorBlockedUntil){recordDbUsage('Upstash / espelhamento em pausa',{skipped:1});return;}
    const ttl=await redis.pttl(cooldown);
    const revision=await redis.hget('upstash:lancamentos:contingencia:v1','__revision')||'0';
    if(!this.mirrorSnapshot||this.mirrorSnapshot.revision!==revision||Date.now()-this.mirrorSnapshot.loadedAt>=30*60_000){
      const receipts=await loadContingenciaIdentificada();
      this.mirrorSnapshot={revision,loadedAt:Date.now(),receipts:receipts.map(x=>({...x,digest:createHash('sha256').update(JSON.stringify(x.receipt)).digest('hex')})),ack:await redis.hgetall(key)};
      recordDbUsage('Upstash / recuperação do diário',{calls:1});
    }
    const snapshot=this.mirrorSnapshot;
    const pending=snapshot.receipts.filter(x=>snapshot.ack[x.id]!==x.digest);
    const total=snapshot.receipts.reduce((n,x)=>n+x.receipt.rows.length,0);
    let confirmados=total-pending.reduce((n,x)=>n+x.receipt.rows.length,0),gravados=0,falhas=0;
    this.firebaseMirrorConfirmedCount=confirmados;this.firebaseMirrorQuotaBlocked=ttl>0;
    if(ttl>0){this.mirrorBlockedUntil=Date.now()+ttl;return {total,confirmados,gravados,pendentes:total-confirmados,falhas};}
    if(!pending.length){recordDbUsage('Upstash / espelhamento sem pendências',{skipped:1});return {total,confirmados,gravados,pendentes:0,falhas};}
    const token=randomUUID();
    if(await redis.set(lock,token,'EX',300,'NX')!=='OK')return;
    try {
      // At most one receipt per pass; no full journal replay or startup wait.
      for(const {id,receipt,digest} of pending){
        if(await redis.hget(key,id)===digest){snapshot.ack[id]=digest;confirmados+=receipt.rows.length;this.firebaseMirrorConfirmedCount=confirmados;continue;}
        const retryKey='upstash:lancamentos:firebase_mirror_retry:'+id+':'+digest;
        if(await redis.get(retryKey))continue;
        try{
          // Reserve worst-case document operations, including up to five
          // transaction attempts. Never reset on process restart.
          const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
          const cost=5*(1+receipt.rows.length+receipt.tempos.length*2);
          const budget='upstash:firebase:mirror:budget:'+day;
          const reserved=await redis.eval("local used=tonumber(redis.call('GET',KEYS[1]) or '0'); if used+tonumber(ARGV[1])>tonumber(ARGV[2]) then return 0 end redis.call('INCRBY',KEYS[1],ARGV[1]); redis.call('EXPIRE',KEYS[1],259200); return 1",1,budget,cost,5000);
          if(Number(reserved)!==1){console.warn('[Contingência] Orçamento diário do espelhamento atingido.');break;}
          const result=await espelharContingenciaFirebase(id,receipt);
          await redis.hset(key,id,digest);
          await redis.persist(key);
          snapshot.ack[id]=digest;
          recordDbUsage('Upstash / confirmação de espelho',{writes:1});
          confirmados+=receipt.rows.length;gravados+=result.gravados;
          this.lastFirebaseSync=new Date().toISOString();
          this.firebaseMirrorConfirmedCount=confirmados;
          this.firebaseMirrorQuotaBlocked=false;
          console.info('[Contingência] Firebase lote confirmado:',JSON.stringify({id,...result}));
        }catch(error){
          falhas+=receipt.rows.length;
          const code=String((error as {code?:unknown})?.code||'');
          const message=error instanceof Error?error.message:'erro desconhecido';
          if(/resource[-_ ]exhausted|quota limit exceeded/i.test(code+' '+message)){
            await redis.set(cooldown,'1','EX',1800);
            this.firebaseMirrorQuotaBlocked=true;
            this.mirrorBlockedUntil=Date.now()+30*60_000;
          }else{
            await redis.set(retryKey,'1','EX',3600);
          }
          console.error('[Contingência] Firebase lote pendente:',JSON.stringify({id,caixas:receipt.rows.length,erro:message}));
        }
        break;
      }
      if(pending.length)console.info('[Contingência] Firebase espelhamento incremental:',JSON.stringify({total,confirmados,gravados,pendentes:total-confirmados,falhas}));
      return {total,confirmados,gravados,pendentes:total-confirmados,falhas};
    }finally{
      await redis.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",1,lock,token).catch(()=>{});
    }
  }

  private async corrigirTresGustavo(pairs: unknown) {
    const expected=['1665929111:545094872','1665929120:545095490','1665929294:545134410'];
    if(!Array.isArray(pairs)||JSON.stringify([...pairs].sort())!==JSON.stringify(expected)) throw new Error('Lista de correção divergente.');
    return this.runLancamentosWrite(async()=>{
      const from=this.data.separadores.filter(s=>s.nome.trim().toUpperCase()==='ITALLO');
      const to=this.data.separadores.filter(s=>s.nome.trim().toUpperCase()==='GUSTAVO');
      if(from.length!==1||to.length!==1||!to[0].ativo) throw new Error('Cadastro de separadores não confirmado.');
      const receipts=await loadContingenciaIdentificada();
      const today=receipts.find(r=>r.id==='admin_e90687d0759ccbfd0894af071848fd51c3181d0da6a952c4');
      const reference=today?.receipt.rows.find(row=>row.separador_id===to[0].id);
      if(!reference||getSaoPauloDateStr(Date.parse(reference.data))!=='2026-12-04') throw new Error('Data do lote de Gustavo não confirmada.');
      const selected:Lancamento[]=[];
      for(const pair of expected){
        const [caixa,pedido]=pair.split(':');
        const found=this.data.lancamentos.filter(row=>row.caixa===caixa&&row.pedido===pedido);
        if(found.length!==1||![from[0].id,to[0].id].includes(found[0].separador_id)) throw new Error('Lançamento divergente: '+caixa);
        selected.push(found[0]);
      }
      const saved=await corrigirSeparadorContingencia('admin_20261204_itallo_gustavo_3_v1',selected,from[0],to[0],reference.data);
      const replacements=new Map(saved.rows.map(row=>[row.id,row]));
      this.data.lancamentos=this.data.lancamentos.map(row=>replacements.get(row.id)||row);
      this.persist();
      await saveLancamentosToUpstash(this.data.lancamentos);
      console.info('[Contingência] correção Gustavo:',JSON.stringify({solicitadas:3,corrigidas:saved.changed,confirmadas:saved.rows.length,replayed:saved.replayed,itens:saved.rows.reduce((sum,row)=>sum+row.itens,0),data:reference.data}));
      return saved;
    });
  }

  private async retirarItalloAdministrativo(pairs: unknown) {
    // Never execute the Redis-backed contingency deletion in Firestore-only mode.
    // This administrative operation requires an audited Firestore replacement first.
    if(firestoreOnlyRequested())throw Error('FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY');
    if(!Array.isArray(pairs)||pairs.length!==29||new Set(pairs).size!==29||pairs.some(p=>typeof p!=='string'||!/^\d{10}:\d{9}$/.test(p))) throw new Error('Lista de retirada inválida.');
    return this.runLancamentosWrite(async()=>{
      const operators=this.data.separadores.filter(s=>s.nome.trim().toUpperCase()==='ITALLO');
      if(operators.length!==1) throw new Error('Cadastro de ITALLO não confirmado.');
      const saved=await retirarItalloContingencia(pairs,operators[0].id,this.data.lancamentos);
      const removedIds=new Set(saved.rows.map(row=>row.id));
      this.data.lancamentos=this.data.lancamentos.filter(row=>!removedIds.has(row.id));
      this.pendingLancamentosCount=Math.max(0,this.pendingLancamentosCount-saved.changed);
      this.persist();
      await sharePointOutbox.stage(saved.rows.filter(row=>!this.data.lancamentos.some(l=>l.pedido===row.pedido)),'DELETE').catch(()=>console.error('[SharePoint] Retirada administrativa pendente de auditoria.'));
      await saveLancamentosToUpstash(this.data.lancamentos);
      console.info('[Contingência] retirada administrativa:',JSON.stringify({solicitadas:29,retiradas:saved.changed,confirmadas:saved.rows.length,replayed:saved.replayed,separador:operators[0].nome,itens:saved.rows.reduce((sum,row)=>sum+row.itens,0)}));
      return saved;
    });
  }

  private async transferirLoteAdministrativo(pairs: unknown) {
    if (!Array.isArray(pairs) || pairs.length !== 31 || new Set(pairs).size !== 31 || pairs.some(p=>typeof p !== 'string' || !/^\d{10}:\d{9}$/.test(p))) throw new Error('Lista de transferência inválida.');
    if(firestoreOnlyRequested())return this.runFreshConfirmationWrite(async()=>{
      const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
      const from=this.data.separadores.filter(s=>norm(s.nome)==='HUMBERTO');
      const to=this.data.separadores.filter(s=>norm(s.nome)==='DEISE');
      if(from.length!==1||to.length!==1||!to[0].ativo)throw Error('Cadastro de origem ou destino não confirmado.');
      const client=getFirestoreDb();
      if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const repository=createOperationalRepository(createFirestoreOperationalStorage(client));
      // Always use the authoritative revision and rows; no stale in-memory overwrite.
      const snapshot=await repository.load('lancamentos');
      const current=snapshot.rows as Lancamento[];
      const selected:Lancamento[]=[];
      for(const pair of pairs){
        const [caixa,pedido]=String(pair).split(':');
        const matches=current.filter(row=>row.caixa===caixa&&row.pedido===pedido);
        if(matches.length!==1||![from[0].id,to[0].id].includes(matches[0].separador_id))
          throw Error('Lançamento não corresponde à transferência: '+caixa);
        selected.push(matches[0]);
      }
      const pending=selected.filter(row=>row.separador_id===from[0].id);
      if(pending.length){
        const committed=await createOperationalTransferService(repository).transfer({
          ids:pending.map(row=>row.id),fromOperatorId:from[0].id,toOperatorId:to[0].id,
          expectedRevision:snapshot.revision
        });
        this.data.lancamentos=committed.rows as Lancamento[];
        this.freshOperationalRevisions.set('lancamentos',committed.revision);
        this.launchIndex.invalidate();
      }else{
        this.data.lancamentos=current;
        this.freshOperationalRevisions.set('lancamentos',snapshot.revision);
        this.launchIndex.invalidate();
      }
      // No Upstash write, no legacy contingency receipt; replay is derived from canonical IDs.
      const rows=selected.map(row=>({...row,separador_id:to[0].id}));
      return {changed:pending.length,rows,replayed:pending.length===0};
    });
    return this.runLancamentosWrite(async () => {
      const norm = (s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
      const from = this.data.separadores.filter(s=>norm(s.nome)==='HUMBERTO');
      const to = this.data.separadores.filter(s=>norm(s.nome)==='DEISE');
      if(from.length!==1 || to.length!==1 || !to[0].ativo) throw new Error('Cadastro de origem ou destino não confirmado.');
      const selected: Lancamento[] = [];
      for(const pair of pairs) {
        const [caixa,pedido] = String(pair).split(':');
        const rows = this.data.lancamentos.filter(l=>l.caixa===caixa && l.pedido===pedido);
        if(rows.length!==1 || ![from[0].id,to[0].id].includes(rows[0].separador_id)) throw new Error('Lançamento não corresponde à transferência: '+caixa);
        selected.push(rows[0]);
      }
      const saved = await corrigirSeparadorContingencia('admin_20261203_transfer_31_v1',selected,from[0],to[0]);
      const replacements = new Map(saved.rows.map(row=>[row.id,row]));
      this.data.lancamentos = this.data.lancamentos.map(row=>replacements.get(row.id)||row);
      this.persist();
      await saveLancamentosToUpstash(this.data.lancamentos);
      console.info('[Contingência] transferência administrativa:',JSON.stringify({solicitadas:31,transferidas:saved.changed,confirmadas:saved.rows.length,replayed:saved.replayed,origem:from[0].nome,destino:to[0].nome,itens:saved.rows.reduce((sum,row)=>sum+row.itens,0)}));
      return saved;
    });
  }

  /** Refresh authoritative snapshots after another instance wins the CAS.
   * Re-run the entire entry point, not a previously prepared snapshot: duplicate
   * checks, receipt checks and operation-time calculations must all be repeated. */
  private async refreshFreshConfirmationSnapshots():Promise<void>{
    const db=getFirestoreDb();
    if(!db)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const repository=createOperationalRepository(createFirestoreOperationalStorage(db));
    const names=['lancamentos','tempos_operacao','confirmacoes_lancamentos'] as const;
    const snapshots=await Promise.all(names.map(name=>repository.load(name)));
    // Publish only after all remote reads and validations succeed.
    this.data.lancamentos=snapshots[0].rows as Lancamento[];
    this.data.tempos_operacao=snapshots[1].rows as TempoOperacao[];
    names.forEach((name,index)=>this.freshOperationalRevisions.set(name,snapshots[index].revision));
    this.launchIndex.invalidate();
  }

  private runFreshConfirmationWrite<T>(operation:()=>Promise<T>):Promise<T>{
    if(!firestoreOnlyRequested())return this.runLancamentosWrite(operation);
    const execute=async():Promise<T>=>{
      // Bounded retry; never retry transport/unknown-commit failures blindly.
      for(let attempt=0;attempt<3;attempt++){
        try{return await operation();}
        catch(error){
          if((error as {code?:string})?.code!=='FIRESTORE_OPERATIONAL_CONFLICT'||attempt===2)throw error;
          await this.refreshFreshConfirmationSnapshots();
        }
      }
      throw Error('FIRESTORE_OPERATIONAL_CONFLICT');
    };
    const result=this.lancamentosWriteTail.then(execute);
    this.lancamentosWriteTail=result.then(()=>{},()=>{});
    return result;
  }

  private runFreshEditWrite<T>(operation:()=>Promise<T>):Promise<T>{
    const result=this.lancamentosWriteTail.then(operation);
    this.lancamentosWriteTail=result.then(()=>{},()=>{});
    return result;
  }

  public addLancamento(entry: Parameters<Database['performAddLancamento']>[0], confirmacaoId?: string) {
    return this.runFreshConfirmationWrite(() => this.performAddLancamento(entry, confirmacaoId));
  }

  public bulkAddLancamentos(entries: Parameters<Database['performBulkAddLancamentos']>[0], confirmacaoId?: string) {
    return this.runFreshConfirmationWrite(() => this.performBulkAddLancamentos(entries, confirmacaoId));
  }

  private async publishConfirmedLancamentos(lancamentos: Lancamento[], tempos: TempoOperacao[], emergency = false) {
    const ids=new Set(this.data.lancamentos.map(l=>l.id));
    for (const item of lancamentos) {
      if(!ids.has(item.id)){this.data.lancamentos.push(item);ids.add(item.id);}
    }
    if (!this.data.tempos_operacao) this.data.tempos_operacao = [];
    const novosTempos = tempos.filter(tempo => !this.data.tempos_operacao.some(t => t.id === tempo.id));
    for (const tempo of novosTempos) this.data.tempos_operacao.unshift(tempo);
    this.persist();
    // Firebase is already committed. Cache failure must not turn a saved lot into
    // a failed confirmation or invite the operator to submit it as a new lot.
    await Promise.allSettled([
      sharePointOutbox.stage(lancamentos).catch(()=>console.warn('[SharePoint] Bipes serão recuperados pela reconciliação.')),
      ...((emergency||this.hasIncompleteHistory())?[]:[saveLancamentosToUpstash(this.data.lancamentos,true)]),
      ...(!emergency&&novosTempos.length ? [saveTemposOperacaoToUpstash(this.data.tempos_operacao)] : []),
      ...novosTempos.map(async tempo => {
        const timestamp = Date.parse(tempo.timestampConfirmacao);
        if (this.data.tempos_operacao.some(t => t.operadorId === tempo.operadorId && Date.parse(t.timestampConfirmacao) > timestamp)) return;
        const estado = this.getEstadoAtividadeOperador(tempo.operadorId);
        if (estado?.status === 'encerrado' && Date.parse(estado.updatedAt) > timestamp) return;
        if (estado?.status === 'encerrado') {
          if (!emergency) await this.reabrirAtividadeOperador(tempo.operadorId, tempo.nomeOperador);
        }
        await setOperadorUltimoBip(tempo.operadorId, Date.parse(tempo.timestampConfirmacao), tempo.loteId);
      })
    ]);
  }

  private async confirmLancamentos<T>(identity: { id: string; fingerprint: string }, rows: Lancamento[], response: T) {
    if(this.hasIncompleteHistory()){
      const cutoff=this.missingLaunchMonths.map(x=>x.month).sort().at(-1)!;
      for(const row of rows){
        const box=this.findCaixaByCodeSync(row.caixa);
        // A missing older launch month cannot safely certify old or unknown orders.
        // Require a known box captured after that month, plus matching official material data.
        const captured=String(box?.data_captacao||'').slice(0,10);
        if(!box||!/^\d{4}-\d{2}-\d{2}$/.test(captured)||captured.slice(0,7)<=cutoff||row.data.slice(0,7)<=cutoff||!box.pedido||row.pedido!==box.pedido||row.itens!==box.itens||!this.getSeparadorById(row.separador_id)?.ativo)throw Object.assign(Error('Histórico anterior indisponível: confirme apenas caixas da Base Geral captadas após '+cutoff+', com pedido e materiais correspondentes.'),{statusCode:503});
      }
    }
    if(firestoreOnlyRequested()){
      const db=getFirestoreDb();
      if(!db)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const repository=createOperationalRepository(createFirestoreOperationalStorage(db));
      const prior=await this.consultarConfirmacao(identity);
      if(prior)return {...prior.response,replayed:true};
      const porOperador=[...new Map(rows.map(row=>[row.separador_id,row])).values()];
      const tempos:TempoOperacao[]=[];
      for(const row of porOperador){
        const tempo=await this.prepararConfirmacaoLote({operadorId:row.separador_id,nomeOperador:row.separador_nome,loteId:identity.id,customTimestamp:row.loteConfirmadoEm});
        tempos.push({...tempo,id:`top_${identity.id}_${tempos.length}`});
      }
      const expectedRevisions={
        lancamentos:this.freshOperationalRevisions.get('lancamentos'),
        tempos_operacao:this.freshOperationalRevisions.get('tempos_operacao'),
        confirmacoes_lancamentos:this.freshOperationalRevisions.get('confirmacoes_lancamentos')
      };
      if(Object.values(expectedRevisions).some(value=>value===undefined))throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
      // A single scan returns {lancamento}, while durable receipt provenance
      // requires {lancamentos}. Persist both shapes for compatibility with the
      // existing API without changing the response returned to the caller.
      const receiptResponse=(response&&typeof response==='object'&&!Array.isArray(response)&&
        'lancamento' in response&&!('lancamentos' in response))
        ? {...response,lancamentos:rows}
        :response;
      // Stage every complete SharePoint UPSERT in the SAME transaction as the
      // business snapshots and confirmation receipt. Until reconciliation,
      // events are held permanently and cannot be dispatched by a worker.
      const outboxEvents=rows.filter(row=>!row.pedidoPendente).map(row=>{
        const event=makeEvent(row,'UPSERT');
        return {pedido:event.pedido,chave_evento:event.chave_evento,event};
      });
      const committed=await repository.confirmBatch({
        id:identity.id,fingerprint:identity.fingerprint,
        lancamentos:[...this.data.lancamentos,...rows],
        tempos:[...tempos,...(this.data.tempos_operacao||[])],
        expectedRevisions:expectedRevisions as {lancamentos:number;tempos_operacao:number;confirmacoes_lancamentos:number},
        response:receiptResponse,
        outboxEvents
      });
      if(committed.replayed){
        // A concurrent process committed this ID: refresh before answering.
        const snapshots=await Promise.all(['lancamentos','tempos_operacao','confirmacoes_lancamentos'].map(name=>repository.load(name as 'lancamentos'|'tempos_operacao'|'confirmacoes_lancamentos')));
        this.data.lancamentos=snapshots[0].rows as Lancamento[];
        this.data.tempos_operacao=snapshots[1].rows as TempoOperacao[];
        ['lancamentos','tempos_operacao','confirmacoes_lancamentos'].forEach((name,i)=>this.freshOperationalRevisions.set(name,snapshots[i].revision));
        this.launchIndex.invalidate();
        return {...(committed.response as object),replayed:true};
      }
      for(const [name,revision] of Object.entries(committed.revisions||{}))this.freshOperationalRevisions.set(name,revision);
      // Mirror the exact arrays persisted by confirmBatch, including their order.
      // A different in-memory order can corrupt the next revision-based operation.
      this.data.lancamentos=[...this.data.lancamentos,...rows];
      this.data.tempos_operacao=[...tempos,...(this.data.tempos_operacao||[])];
      this.launchIndex.invalidate();
      // Never call publishConfirmedLancamentos here: it invokes Redis and activity writers.
      return {...(committed.response as object),replayed:false};
    }
    const porOperador = [...new Map(rows.map(row => [row.separador_id, row])).values()];
    // Read legacy Redis fallback before the transaction; no side effects while staging.
    const prepared = new Map<string, TempoOperacao>();
    for (const row of porOperador) {
      prepared.set(row.separador_id, await this.prepararConfirmacaoLote({
        operadorId: row.separador_id, nomeOperador: row.separador_nome,
        loteId: identity.id, customTimestamp: row.loteConfirmadoEm
      }));
    }
    if (this.contingenciaAtiva()) {
      const tempos = porOperador.map((row, i) => ({ ...prepared.get(row.separador_id)!, id: `top_${identity.id}_${i}` }));
      const saved = await commitContingencia(identity, rows, response, tempos);
      this.pendingLancamentosCount += saved.rows.length;
      await this.publishConfirmedLancamentos(saved.rows, saved.tempos, true);
      return { ...saved.response, pendenteFirebase: true, replayed: false };
    }
    const committed = await commitLancamentoConfirmation(identity, rows, response, async previous => {
      const tempos: TempoOperacao[] = [];
      for (const row of porOperador) {
        const prev = previous.get(row.separador_id);
        const tempo = prev ? await this.prepararConfirmacaoLote({
          operadorId: row.separador_id, nomeOperador: row.separador_nome,
          loteId: identity.id, customTimestamp: row.loteConfirmadoEm
        }, { timestamp: Date.parse(prev.timestampConfirmacao), loteId: prev.loteId }) : prepared.get(row.separador_id)!;
        tempos.push({ ...tempo, id: `top_${identity.id}_${tempos.length}` });
      }
      return tempos;
    });
    if (committed.replayed) {
      const receipt = await getLancamentoConfirmation(identity);
      if (!receipt) throw new Error('Confirmação indisponível. Tente novamente com o mesmo lote.');
      await this.publishConfirmedLancamentos(receipt.response.lancamentos || [receipt.response.lancamento].filter(Boolean), receipt.tempos);
      return { ...receipt.response, replayed: true };
    }
    await this.publishConfirmedLancamentos(rows, committed.tempos);
    return { ...committed.response, replayed: false };
  }


  private async performAddLancamento(entry: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    autor: string;
    autor_email: string;
    data?: string;
    observacoes?: string;
  }, confirmacaoId?: string) {
    const identity = confirmationIdentity('single', entry, confirmacaoId);
    const receipt = await this.consultarConfirmacao(identity);
    if (receipt) {
      if(!firestoreOnlyRequested())await this.publishConfirmedLancamentos([receipt.response.lancamento], receipt.tempos, Boolean(receipt.response.pendenteFirebase));
      return { ...receipt.response, replayed: true };
    }
    const sep = this.getSeparadorById(entry.separador_id);
    const separador_nome = sep ? sep.nome : 'Separador Desconhecido';
    const cleanCaixa = entry.caixa.trim().toUpperCase();
    
    // Lookup box in caixas_base if items or pedido not provided
    let pedido = entry.pedido?.trim();
    let itens = Number(entry.itens);

    const baseBox = await this.findCaixaByCode(cleanCaixa) || (pedido ? await this.findCaixaByCode(pedido) : undefined);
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
      loteConfirmacaoId: identity.id,
      loteConfirmadoEm: now.toISOString(),
      id: `lanc_${randomUUID()}`,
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

    return this.confirmLancamentos(identity, [newLancamento], {
      lancamento: newLancamento, isDuplicateWarning, previousLaunchCount: previousLaunches.length
    });
  }

  private async performBulkAddLancamentos(entries: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    autor: string;
    autor_email: string;
    data?: string;
    observacoes?: string;
  }[], confirmacaoId?: string) {
    if (!entries.length || entries.length > 498) {
      throw Object.assign(new Error('Informe de 1 a 498 picklists por confirmação.'), { statusCode: 400 });
    }
    const identity = confirmationIdentity('batch', entries, confirmacaoId);
    const receipt = await this.consultarConfirmacao(identity);
    if (receipt) {
      if(!firestoreOnlyRequested())await this.publishConfirmedLancamentos(receipt.response.lancamentos, receipt.tempos, Boolean(receipt.response.pendenteFirebase));
      return { ...receipt.response, replayed: true };
    }
    const results: Lancamento[] = [];
    const rejectedDuplicates: Array<{ caixa: string; pedido: string; motivo: string; originalId?: string }> = [];
    let duplicatesCount = 0;
    const now = new Date();

    // Sets to prevent duplicates inside the batch itself
    const loteConfirmacaoId = identity.id;
    const batchCaixasSeen = new Set<string>();
    const batchPedidosSeen = new Set<string>();

    for (const entry of entries) {
      if (!entry.caixa || !entry.separador_id) continue;
      const cleanCaixa = entry.caixa.trim().toUpperCase();
      const sep = this.getSeparadorById(entry.separador_id);
      const separador_nome = sep ? sep.nome : 'Separador';

      let pedido = entry.pedido?.trim();
      let itens = Number(entry.itens);

      const baseBox = await this.findCaixaByCode(cleanCaixa) || (pedido ? await this.findCaixaByCode(pedido) : undefined);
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
        loteConfirmacaoId,
        loteConfirmadoEm: now.toISOString(),
        id: `lanc_${randomUUID()}`,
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

      results.push(newLancamento);
    }

    return this.confirmLancamentos(identity, results, {
      lancamentos: results, totalInserted: results.length, duplicatesCount, rejectedDuplicates
    });
  }

  private async refreshLaunchesForFirestoreEdit(): Promise<void> {
    const db=getFirestoreDb();
    if(!db)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const repository=createOperationalRepository(createFirestoreOperationalStorage(db));
    const [launches,separadores]=await Promise.all([repository.load('lancamentos'),repository.load('separadores')]);
    this.data.lancamentos=launches.rows as Lancamento[];
    this.data.separadores=separadores.rows as Separador[];
    this.freshOperationalRevisions.set('lancamentos',launches.revision);
    this.freshOperationalRevisions.set('separadores',separadores.revision);
    this.launchIndex.invalidate();
  }

  public updateLancamento(id: string, updates: Partial<{ separador_id: string; caixa: string; pedido: string; itens: number; observacoes: string }>): Promise<Lancamento | null> {
    const operation=async()=>{
      if(firestoreOnlyRequested())await this.refreshLaunchesForFirestoreEdit();
      const current = this.data.lancamentos.find(l => l.id === id);
      if (!current) return null;
      const item = this.prepareLancamentoEdit(current, updates);
      if (updates.caixa || updates.pedido) {
        const caixa = item.caixa.trim().toUpperCase();
        const pedido = item.pedido?.trim().toUpperCase();
        const conflict = this.data.lancamentos.some(other => other.id !== id && [caixa, pedido].some(code =>
          !!code && [other.caixa, other.pedido].some(value => !!value && areCodesMatching(code, value.trim().toUpperCase()))));
        if (conflict) throw Object.assign(new Error('Já existe um lançamento para essa caixa ou pedido.'), { status: 409 });
      }
      await this.commitLancamentoEdits([item]);
      return item;
    };
    return firestoreOnlyRequested()?this.runFreshEditWrite(operation):this.runLancamentosWrite(operation);
  }

  private prepareLancamentoEdit(current: Lancamento, updates: Partial<Pick<Lancamento, 'separador_id' | 'caixa' | 'pedido' | 'itens' | 'observacoes'>>): Lancamento {
    const item = { ...current, updatedAt: new Date().toISOString() };
    if (updates.separador_id) {
      const sep = this.getSeparadorById(updates.separador_id);
      if (!sep) throw Object.assign(new Error('Separador não encontrado.'), { status: 400 });
      item.separador_id = sep.id;
      item.separador_nome = sep.nome;
    }
    if (updates.caixa) item.caixa = updates.caixa.trim().toUpperCase();
    if (updates.pedido) item.pedido = updates.pedido.trim();
    if (updates.itens !== undefined) item.itens = Math.max(1, Number(updates.itens) || 1);
    if (updates.observacoes !== undefined) item.observacoes = updates.observacoes.trim();
    return item;
  }

  private async commitLancamentoEdits(items: Lancamento[]) {
    if (!items.length) return;
    if(firestoreOnlyRequested()){
      const db=getFirestoreDb();
      if(!db)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const expected=this.freshOperationalRevisions.get('lancamentos');
      const expectedRoster=this.freshOperationalRevisions.get('separadores');
      if(expected===undefined||expectedRoster===undefined)throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
      const repository=createOperationalRepository(createFirestoreOperationalStorage(db));
      const next=await commitFreshLaunchEdits(repository,{
        launches:{revision:expected,rows:this.data.lancamentos},
        roster:{revision:expectedRoster,rows:this.data.separadores},
        items:items as unknown as Array<{id:string;[key:string]:unknown}>
      });
      this.data.lancamentos=next.lancamentos.rows as Lancamento[];
      this.freshOperationalRevisions.set('lancamentos',next.lancamentos.revision);
      this.freshOperationalRevisions.set('separadores',next.separadores.revision);
      this.launchIndex.invalidate();
      this.persist();
      return;
    }
    if (this.contingenciaAtiva()) throw Object.assign(new Error('Edição bloqueada enquanto houver lançamentos pendentes de conciliação.'), {statusCode:503});
    // One Firestore batch: prevent a reported failure after only part of the edit commits.
    if (items.length > 400) throw Object.assign(new Error('Edite até 400 lançamentos por vez.'), { status: 400 });
    this.lancamentosDirtyToken = firebasePrimaryTarget()?undefined:await marcarMutacaoLancamentos();
    try {
      const saved = await batchSaveToFirestore('lancamentos', items);
      if (saved !== items.length) throw new Error('A edição não foi confirmada pelo Firestore.');
    } catch (error) {
      this.lancamentosRecoveryBlocked = true;
      throw error;
    }
    const replacements = new Map(items.map(item => [item.id, item]));
    const previousOrders=this.data.lancamentos.filter(row=>replacements.has(row.id)&&replacements.get(row.id)?.pedido!==row.pedido);
    this.data.lancamentos = this.data.lancamentos.map(item => replacements.get(item.id) || item);
    this.persist();
    await sharePointOutbox.stage(previousOrders.filter(row=>!this.data.lancamentos.some(l=>l.pedido===row.pedido)),'DELETE').catch(()=>console.error('[SharePoint] Retirada de pedido anterior pendente de auditoria.'));
    await sharePointOutbox.stage(items).catch(()=>console.warn('[SharePoint] Atualização será recuperada pela reconciliação.'));
    try {
      if(!firebasePrimaryTarget())await publicarMutacaoLancamentos(this.data.lancamentos, this.lancamentosDirtyToken, this.data.tempos_operacao);
      this.lancamentosDirtyToken = undefined;
    } catch {
      this.lancamentosRecoveryBlocked = true;
      console.warn('Edição confirmada; cache de lançamentos precisa de recuperação.');
    }
  }

  public async deleteLancamento(id: string): Promise<boolean> {
    return (await this.bulkDeleteLancamentos([id])).deletedCount > 0;
  }

  public bulkDeleteLancamentos(ids: string[]): Promise<{ deletedCount: number; deletedIds: string[] }> {
    if(firestoreOnlyRequested())return this.runFreshConfirmationWrite(async()=>{
      this.requireLancamentosReady();
      const db=getFirestoreDb();
      if(!db)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const repository=createOperationalRepository(createFirestoreOperationalStorage(db));
      const [launches,times]=await Promise.all([repository.load('lancamentos'),repository.load('tempos_operacao')]);
      const plan=planFreshLaunchDeletion(launches.rows as Lancamento[],times.rows as TempoOperacao[],ids);
      if(!plan.removed.length)return {deletedCount:0,deletedIds:[]};
      // DELETE events are held in a separate Firestore ledger, atomically with
      // the business removal. Historical UPSERT holds are never overwritten.
      const outboxEvents=plan.removed.filter(row=>!plan.remaining.some(item=>item.pedido===row.pedido)).map(row=>{
        const event=makeEvent(row,'DELETE');
        return {pedido:event.pedido,chave_evento:event.chave_evento,event};
      });
      const snapshots=await repository.replaceBatch([
        {collection:'lancamentos',expectedRevision:launches.revision,rows:plan.remaining},
        {collection:'tempos_operacao',expectedRevision:times.revision,rows:plan.nextTimes}
      ],outboxEvents);
      this.data.lancamentos=plan.remaining;
      this.data.tempos_operacao=plan.nextTimes;
      this.freshOperationalRevisions.set('lancamentos',snapshots.lancamentos.revision);
      this.freshOperationalRevisions.set('tempos_operacao',snapshots.tempos_operacao.revision);
      this.launchIndex.invalidate();
      this.persist();
      return {deletedCount:plan.removed.length,deletedIds:plan.removed.map(row=>row.id)};
    });
    return this.runLancamentosWrite(async () => {
      this.requireLancamentosReady();
      if (this.contingenciaAtiva()) throw Object.assign(new Error('Exclusão bloqueada durante a contingência.'), {statusCode:503});
      const selected = new Set(ids);
      const removed = this.data.lancamentos.filter(l => selected.has(l.id));
      const remaining = this.data.lancamentos.filter(l => !selected.has(l.id));
      if (!removed.length) return { deletedCount: 0, deletedIds: [] };
      const lotes = [...new Map(removed.filter(l => l.loteConfirmacaoId).map(l => [
        JSON.stringify([l.separador_id, l.loteConfirmacaoId]), {operadorId:l.separador_id,loteId:l.loteConfirmacaoId!,timestampConfirmacao:l.loteConfirmadoEm || l.data}
      ])).values()].filter(lote => !remaining.some(l => l.separador_id === lote.operadorId && l.loteConfirmacaoId === lote.loteId));
      this.lancamentosDirtyToken = firebasePrimaryTarget()?undefined:await marcarMutacaoLancamentos();
      let marks: TempoOperacao[];
      try {
        marks = await excluirLancamentosConfirmados(removed.map(l => l.id), lotes);
      } catch (error) {
        this.lancamentosRecoveryBlocked = true;
        throw error;
      }
      this.data.lancamentos = remaining;
      await sharePointOutbox.stage(removed.filter(row=>!remaining.some(l=>l.pedido===row.pedido)),'DELETE').catch(()=>console.error('[SharePoint] Exclusão pendente de auditoria.'));
      const marked = new Map((marks || []).map(t => [t.id,t]));
      this.data.tempos_operacao = this.data.tempos_operacao.map(t => marked.get(t.id) || t);
      for (const t of marks || []) if (!this.data.tempos_operacao.some(x => x.id === t.id)) this.data.tempos_operacao.push(t);
      this.persist();
      try {
        if(!firebasePrimaryTarget())await publicarMutacaoLancamentos(remaining, this.lancamentosDirtyToken, this.data.tempos_operacao);
        this.lancamentosDirtyToken = undefined;
      } catch (error) {
        this.lancamentosRecoveryBlocked = true;
        console.warn('Exclusão confirmada; cache precisa de recuperação:', error);
      }
      return {deletedCount:removed.length, deletedIds:removed.map(l => l.id)};
    });
  }

  public bulkUpdateLancamentos(ids: string[], updates: { separador_id?: string; observacoes?: string; itens?: number }): Promise<{ updatedCount: number; updated: Lancamento[] }> {
    const operation=async()=>{
      if(firestoreOnlyRequested())await this.refreshLaunchesForFirestoreEdit();
      const idSet = new Set(ids);
      const changes = { separador_id: updates.separador_id, observacoes: updates.observacoes, itens: updates.itens };
      const updated = this.data.lancamentos.filter(item => idSet.has(item.id)).map(item => this.prepareLancamentoEdit(item, changes));
      await this.commitLancamentoEdits(updated);
      return { updatedCount: updated.length, updated };
    };
    return firestoreOnlyRequested()?this.runFreshEditWrite(operation):this.runLancamentosWrite(operation);
  }

  public resetToSeeds(): DatabaseSchema {
    // A instalação Firestore-only não possui dados de demonstração nem contas padrão.
    // Uma redefinição local não deve apagar o supervisor em memória e, sobretudo,
    // não deve produzir um estado diferente dos documentos canônicos do Firestore.
    if (firestoreOnlyRequested()) {
      throw Object.assign(new Error('FIRESTORE_ONLY_RESET_FORBIDDEN'), {code: 'FIRESTORE_ONLY_RESET_FORBIDDEN'});
    }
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

  private canWriteNetworkTarget(target: string): boolean {
    const approved = process.env.NETWORK_DB_PATH;
    // Browser-supplied paths are preferences; only the host configuration grants filesystem access.
    return !!approved && path.isAbsolute(approved) && path.resolve(target) === path.resolve(approved)
      && path.extname(approved).toLowerCase() === '.json';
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
    return this.runTemposOciososWrite(()=>this.performIniciarTempoOcioso(entry));
  }
  private async performIniciarTempoOcioso(entry: {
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
      await this.performFinalizarTempoOcioso(activePause.id, 'Fechado automaticamente ao iniciar nova pausa');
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

    if(firestoreOnlyRequested())await this.commitFreshTemposOciosos([...this.data.tempos_ociosos,newRecord]);
    else await saveDocumentToFirestore('tempos_ociosos', newRecord.id, newRecord);
    this.data.tempos_ociosos.push(newRecord);
    this.persist();
    return newRecord;
  }

  public async finalizarTempoOcioso(id: string, observacao?: string, hora_fim?: string): Promise<TempoOcioso | null> {
    return this.runTemposOciososWrite(()=>this.performFinalizarTempoOcioso(id, observacao, hora_fim));
  }
  private async performFinalizarTempoOcioso(id: string, observacao?: string, hora_fim?: string): Promise<TempoOcioso | null> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const index = this.data.tempos_ociosos.findIndex(t => t.id === id);
    if (index < 0) return null;
    const record = { ...this.data.tempos_ociosos[index] };

    const brNow = getBrazilLocalTime();
    const horaFimStr = hora_fim || brNow.time;
    record.hora_fim = horaFimStr;
    record.status = 'finalizado';

    if (observacao) {
      record.observacao = record.observacao ? `${record.observacao} | ${observacao}` : observacao;
    }

    // Calculate duration in minutes with seconds precision
    try {
      const [hIni, mIni, sIni] = record.hora_inicio.split(':').map(Number);
      const [hFim, mFim, sFim] = horaFimStr.split(':').map(Number);
      if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
        let diffSecs = (hFim * 3600 + mFim * 60 + (sFim || 0)) - (hIni * 3600 + mIni * 60 + (sIni || 0));
        if (diffSecs < 0) diffSecs += 24 * 3600; // Next day wrap
        record.duracao_minutos = Math.max(0, Math.round(diffSecs / 60));
      }
    } catch {
      // Fallback
    }

    record.updatedAt = new Date().toISOString();
    if(firestoreOnlyRequested())await this.commitFreshTemposOciosos(this.data.tempos_ociosos.map((row,i)=>i===index?record:row));
    else await saveDocumentToFirestore('tempos_ociosos', record.id, record);
    this.data.tempos_ociosos[index] = record;
    this.persist();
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
    return this.runTemposOciososWrite(()=>this.performAddTempoOciosoManual(entry));
  }
  private async performAddTempoOciosoManual(entry: {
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
        const [hIni, mIni, sIni] = entry.hora_inicio.split(':').map(Number);
        const [hFim, mFim, sFim] = entry.hora_fim.split(':').map(Number);
        if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
          let diffSecs = (hFim * 3600 + mFim * 60 + (sFim || 0)) - (hIni * 3600 + mIni * 60 + (sIni || 0));
          if (diffSecs < 0) diffSecs += 24 * 3600;
          duracao = Math.max(0, Math.round(diffSecs / 60));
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

    if(firestoreOnlyRequested())await this.commitFreshTemposOciosos([...this.data.tempos_ociosos,newRecord]);
    else await saveDocumentToFirestore('tempos_ociosos', newRecord.id, newRecord);
    this.data.tempos_ociosos.push(newRecord);
    this.persist();
    return newRecord;
  }

  public async updateTempoOcioso(id: string, updates: Partial<TempoOcioso>): Promise<TempoOcioso | null> {
    return this.runTemposOciososWrite(()=>this.performUpdateTempoOcioso(id, updates));
  }
  private async performUpdateTempoOcioso(id: string, updates: Partial<TempoOcioso>): Promise<TempoOcioso | null> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const index = this.data.tempos_ociosos.findIndex(t => t.id === id);
    if (index < 0) return null;
    const record = { ...this.data.tempos_ociosos[index] };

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
        const [hIni, mIni, sIni] = record.hora_inicio.split(':').map(Number);
        const [hFim, mFim, sFim] = record.hora_fim.split(':').map(Number);
        if (!isNaN(hIni) && !isNaN(mIni) && !isNaN(hFim) && !isNaN(mFim)) {
          let diffSecs = (hFim * 3600 + mFim * 60 + (sFim || 0)) - (hIni * 3600 + mIni * 60 + (sIni || 0));
          if (diffSecs < 0) diffSecs += 24 * 3600;
          record.duracao_minutos = Math.max(0, Math.round(diffSecs / 60));
        }
      } catch {
        // keep old
      }
    } else if (!record.hora_fim) {
      record.duracao_minutos = undefined;
    }

    record.updatedAt = new Date().toISOString();
    if(firestoreOnlyRequested())await this.commitFreshTemposOciosos(this.data.tempos_ociosos.map((row,i)=>i===index?record:row));
    else await saveDocumentToFirestore('tempos_ociosos', record.id, record);
    this.data.tempos_ociosos[index] = record;
    this.persist();
    return record;
  }

  public async deleteTempoOcioso(id: string): Promise<boolean> {
    return this.runTemposOciososWrite(()=>this.performDeleteTempoOcioso(id));
  }
  private async performDeleteTempoOcioso(id: string): Promise<boolean> {
    if (!this.data.tempos_ociosos) this.data.tempos_ociosos = [];
    const index = this.data.tempos_ociosos.findIndex(t => t.id === id);
    if (index === -1) return false;
    if(firestoreOnlyRequested())await this.commitFreshTemposOciosos(this.data.tempos_ociosos.filter(record=>record.id!==id));
    else await deleteDocumentFromFirestore('tempos_ociosos', id);
    this.data.tempos_ociosos = this.data.tempos_ociosos.filter(record => record.id !== id);
    this.persist();
    return true;
  }

  // --- TEMPOS DE OPERAÇÃO E INTERVALO ENTRE LOTES BIPADOS ---

  public getConfigTemposOperacao(): ConfigTemposOperacao {
    if (!this.data.config_tempos_operacao) {
      this.data.config_tempos_operacao = { limiarPausaProlongadaMinutos: 60 };
    }
    return this.data.config_tempos_operacao;
  }

  public async updateConfigTemposOperacao(updates:Partial<ConfigTemposOperacao>,autor?:string):Promise<ConfigTemposOperacao>{
    const candidate={...(this.data.config_tempos_operacao||{limiarPausaProlongadaMinutos:60}),updatedAt:new Date().toISOString(),updatedBy:autor||'Admin'};
    if(typeof updates.limiarPausaProlongadaMinutos==='number'&&updates.limiarPausaProlongadaMinutos>=5)candidate.limiarPausaProlongadaMinutos=updates.limiarPausaProlongadaMinutos;
    await saveDocumentToFirestore('config','tempos_operacao',candidate);
    this.data.config_tempos_operacao=candidate;
    void saveConfigTemposOperacaoToUpstash(candidate).catch(console.warn);return candidate;
  }

  private temposOperacaoWriteTail:Promise<void>=Promise.resolve();
  private runTemposOperacaoWrite<T>(operation:()=>Promise<T>):Promise<T>{
    if(!firestoreOnlyRequested())return operation();
    const result=this.temposOperacaoWriteTail.then(operation);
    this.temposOperacaoWriteTail=result.then(()=>{},()=>{});
    return result;
  }
  private async commitFreshTemposOperacao(rows:TempoOperacao[]):Promise<void>{
    const expected=this.freshOperationalRevisions.get('tempos_operacao');
    if(expected===undefined)throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
    const client=getFirestoreDb();
    if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const clean=JSON.parse(JSON.stringify(rows)) as TempoOperacao[];
    const next=await createOperationalRepository(createFirestoreOperationalStorage(client)).replace('tempos_operacao',expected,clean);
    this.freshOperationalRevisions.set('tempos_operacao',next.revision);
  }
  public async registrarConfirmacaoLote(params: {
    operadorId: string;
    nomeOperador: string;
    loteId: string;
    customTimestamp?: string;
  }): Promise<TempoOperacao> {
    return this.runTemposOperacaoWrite(async()=>{
      const tempo = await this.prepararConfirmacaoLote(params);
      if(firestoreOnlyRequested()){
        await this.commitFreshTemposOperacao([tempo,...(this.data.tempos_operacao||[])]);
      }
      if (!this.data.tempos_operacao) this.data.tempos_operacao = [];
      this.data.tempos_operacao.unshift(tempo);
      if(!firestoreOnlyRequested()){
        const nowMs = params.customTimestamp ? new Date(params.customTimestamp).getTime() : Date.now();
        await setOperadorUltimoBip(params.operadorId, nowMs, params.loteId);
      }
      return tempo;
    });
  }

  private async prepararConfirmacaoLote(params: {
    operadorId: string;
    nomeOperador: string;
    loteId: string;
    customTimestamp?: string;
  }, previous?: { timestamp: number; loteId?: string }): Promise<TempoOperacao> {
    
    const nowMs = params.customTimestamp ? new Date(params.customTimestamp).getTime() : Date.now();
    const boundaries = getSaoPauloDayBoundaries(nowMs);

    // 1. Verifica se a atividade do operador estava encerrada manualmente
    const estadoAtividade = this.getEstadoAtividadeOperador(params.operadorId);
    const estavaEncerrado = Boolean(estadoAtividade && estadoAtividade.status === 'encerrado');

    // Fresh Firestore recovers the full time history; never consult Redis for last beep.
    let prevRecord = estavaEncerrado ? null : (previous || (firestoreOnlyRequested() ? null : await getOperadorUltimoBip(params.operadorId)));

    // Se não encontrou no Redis e não estava encerrado, busca no histórico em memória daquele operador hoje
    if (!prevRecord && !estavaEncerrado) {
      const recent = [...(this.data.tempos_operacao || [])].sort((a, b) => Date.parse(b.timestampConfirmacao) - Date.parse(a.timestampConfirmacao)).find(t => 
        t.operadorId === params.operadorId && 
        getSaoPauloDayBoundaries(Date.parse(t.timestampConfirmacao)).dateStr === boundaries.dateStr
      );
      if (recent) {
        prevRecord = { timestamp: new Date(recent.timestampConfirmacao).getTime(), loteId: recent.loteId };
      }
    }

    // Verifica se houve reinício / zeragem de indicadores para este operador
    const reinicio = this.getReinicioAtivo(params.operadorId, boundaries.dateStr);
    if (reinicio && prevRecord && prevRecord.timestamp < reinicio.timestampReinicioMs) {
      // O bipe anterior ocorreu ANTES da zeragem dos indicadores.
      // Regra: novos bipes devem alimentar os indicadores normalmente, sem recuperar valores antigos
      // nem contar intervalos anteriores ao reinício.
      prevRecord = null;
    }

    let diffMs = 0;

    if (prevRecord && prevRecord.timestamp > 0) {
      const prevDateStr = getSaoPauloDayBoundaries(prevRecord.timestamp).dateStr;
      // Valida se o bipe anterior ocorreu no mesmo dia operacional em São Paulo
      if (prevDateStr === boundaries.dateStr && nowMs > prevRecord.timestamp) {
        // Encontra se houve retorno antecipado durante o almoço (bipe entre 13:00 e 14:07)
        const opBipesToday = (this.data.tempos_operacao || []).filter(t => 
          t.operadorId === params.operadorId && 
          getSaoPauloDayBoundaries(Date.parse(t.timestampConfirmacao)).dateStr === boundaries.dateStr
        ).map(t => new Date(t.timestampConfirmacao).getTime());

        let primeiroBipeAlmocoMs: number | null = null;
        if (nowMs >= boundaries.lunchStartMs && nowMs < boundaries.lunchAutoResumeMs) {
          primeiroBipeAlmocoMs = nowMs;
        } else {
          const found = opBipesToday.find(t => t >= boundaries.lunchStartMs && t < boundaries.lunchAutoResumeMs);
          if (found) primeiroBipeAlmocoMs = found;
        }

        const opPausasSupervisao = (this.data.tempos_ociosos || []).filter(to => to.separador_id === params.operadorId && to.data === boundaries.dateStr);
        const pausasSupervisaoSegmentos = opPausasSupervisao.map(to => ({
          inicioMs: parseHoraToMs(boundaries.dateStr, to.hora_inicio),
          fimMs: to.hora_fim ? parseHoraToMs(boundaries.dateStr, to.hora_fim) : null,
          tipo: to.tipo
        })).filter(p => p.inicioMs > 0);

        diffMs = calcularTempoAtivoIntervalo(prevRecord.timestamp, nowMs, {
          primeiroBipeAlmocoMs,
          pausasSupervisao: pausasSupervisaoSegmentos
        });
      }
    }

    // Prepara o registro; publicação e avanço do cursor ocorrem somente após o commit.
    const prevTimestampIso = (prevRecord && prevRecord.timestamp > 0) ? new Date(prevRecord.timestamp).toISOString() : null;
    const record: TempoOperacao = {
      id: `top_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      operadorId: params.operadorId,
      nomeOperador: params.nomeOperador,
      loteId: params.loteId,
      loteAnteriorId: prevRecord?.loteId || null,
      tempoOciosoMs: diffMs,
      timestampConfirmacao: new Date(nowMs).toISOString(),
      timestampBipeAnterior: prevTimestampIso,
      pausaDetectada: false, // Regras automáticas substituem antigo limite manual
      createdAt: new Date().toISOString()
    };

    return record;
  }

  public getTemposOperacao(filtro?: { operadorId?: string; data?: string; limite?: number }): TempoOperacao[] {
    if (!this.data.tempos_operacao) this.data.tempos_operacao = [];
    let list = this.data.tempos_operacao;

    if (filtro?.operadorId && filtro.operadorId !== 'todos') {
      list = list.filter(t => t.operadorId === filtro.operadorId);
    }
    if (filtro?.data) {
      list = list.filter(t => t.timestampConfirmacao.startsWith(filtro.data!));
    }
    if (filtro?.limite && filtro.limite > 0) {
      list = list.slice(0, filtro.limite);
    }
    return list;
  }

  private buildOperationReportContext() {
    const launches = new Map<string,Lancamento[]>();
    const confirmations = new Map<string,Set<string>>();
    for(const row of this.data.lancamentos || []){
      const group=launches.get(row.separador_id)||[];group.push(row);launches.set(row.separador_id,group);
      if(row.loteConfirmacaoId){
        const ids=confirmations.get(row.separador_id)||new Set<string>();ids.add(row.loteConfirmacaoId);confirmations.set(row.separador_id,ids);
      }
    }
    const operations = new Map<string,TempoOperacao[]>();
    const deleted = new Set<TempoOperacao>();
    const deletedTimes = new Map<string,number[]>();
    for(const row of this.data.tempos_operacao || []){
      const group=operations.get(row.operadorId)||[];group.push(row);operations.set(row.operadorId,group);
      if(this.isDeletedConfirmation(row,confirmations)){
        deleted.add(row);
        const ts=Date.parse(row.timestampConfirmacao);
        if(Number.isFinite(ts)){const times=deletedTimes.get(row.operadorId)||[];times.push(ts);deletedTimes.set(row.operadorId,times);}
      }
    }
    for(const times of deletedTimes.values())times.sort((a,b)=>a-b);
    const pauses=new Map<string,Map<string,TempoOcioso[]>>();
    for(const row of this.data.tempos_ociosos || []){
      const days=pauses.get(row.separador_id)||new Map<string,TempoOcioso[]>();
      const group=days.get(row.data)||[];group.push(row);days.set(row.data,group);pauses.set(row.separador_id,days);
    }
    const dateCache=new Map<number,ReturnType<typeof getBrazilLocalTime>>();
    const local=(timestamp:number)=>{
      const cached=dateCache.get(timestamp);if(cached)return cached;
      const value=getBrazilLocalTime(new Date(timestamp));dateCache.set(timestamp,value);return value;
    };
    const corte=this.data.corte_metricas_data;
    const auditTimes=(this.data.exclusoes_metricas_antigas||[]).filter(a=>a.dataCorte===corte).map(a=>Date.parse(a.dataOperacao||a.criadoEm)).filter(Number.isFinite);
    const latestAudit=auditTimes.reduce((max,t)=>Math.max(max,t),-Infinity);
    const afterCut=(timestamp:number,day:string)=>!corte||day>=corte||(auditTimes.length>0&&timestamp>latestAudit);
    const hasDeletedBetween=(times:readonly number[],start:number,end:number)=>{
      let lo=0,hi=times.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(times[mid]<=start)lo=mid+1;else hi=mid;}
      return lo<times.length&&times[lo]<end;
    };
    return {launches,operations,deleted,deletedTimes,pauses,local,afterCut,hasDeletedBetween};
  }

  private isDeletedConfirmation(t: TempoOperacao, confirmations?: Map<string,Set<string>>): boolean {
    if (t.loteExcluido) return true;
    // This ID is emitted only by confirmLancamentos for identified confirmations.
    const prefix = `top_${t.loteId}_`;
    const identified = Boolean(t.id?.startsWith(prefix) && /^\d+$/.test(t.id.slice(prefix.length)) && t.loteId?.length >= 16);
    return identified && !(confirmations ? confirmations.get(t.operadorId)?.has(t.loteId) : this.data.lancamentos.some(l => l.loteConfirmacaoId === t.loteId && l.separador_id === t.operadorId));
  }

  public getMetricasProdutividadeOperadores(dataReferencia?: string): MetricasProdutividadeOperador[] {
    this.requireLancamentosReady();
    const targetDate = dataReferencia || getBrazilLocalTime().date;
    const context=this.buildOperationReportContext();
    const historico = this.getRelatorioHistoricoBipes({ dataInicio: targetDate, dataFim: targetDate },context);
    const ativos = new Set(this.data.separadores.filter(s => s.ativo).map(s => s.id));
    return historico.separadores.filter(s => ativos.has(s.operadorId)).map(resumo => {
      const estado = this.getEstadoAtividadeOperador(resumo.operadorId);
      const reinicioMs = resumo.reinicioAplicado ? Date.parse(resumo.reinicioAplicado.data) : 0;
      const encerradoMs = estado?.encerradoEm ? Date.parse(estado.encerradoEm) : 0;
      const encerrado = Boolean(estado?.status === 'encerrado' && encerradoMs &&
        getBrazilLocalTime(new Date(encerradoMs)).date === targetDate && (!reinicioMs || encerradoMs >= reinicioMs));
      const candidatos = [
        ...(resumo.lotesConfirmados || []).map(l => Date.parse(l.confirmadoEm)),
        ...(context.operations.get(resumo.operadorId)||[]).filter(t => !context.deleted.has(t))
          .map(t => Date.parse(t.timestampConfirmacao))
      ].filter(ms => Number.isFinite(ms) && context.local(ms).date === targetDate && (!reinicioMs || ms >= reinicioMs));
      const ultimoMs = candidatos.reduce((a, b) => Math.max(a, b), 0);
      return {
        operadorId: resumo.operadorId, nomeOperador: resumo.nomeOperador,
        totalLotesHoje: resumo.totalLotes, totalCaixasHoje: resumo.totalCaixas, totalItensHoje: resumo.totalItens,
        intervalosConsiderados: resumo.totalIntervalosValidos,
        mediaIntervaloMinutos: resumo.mediaIntervaloMinutos,
        mediaIntervaloFormatada: resumo.mediaIntervaloFormatada,
        tempoAtivoTotalMinutos: resumo.tempoAtivoTotalMinutos,
        tempoAtivoTotalFormatado: resumo.tempoAtivoTotalFormatado,
        minutosOciososHoje: 0, minutosOciososBaseMinutos: 0, minutosOciososFormatado: '0 min',
        pausasProlongadasHoje: 0, ultimoBipTimestamp: ultimoMs ? new Date(ultimoMs).toISOString() : null,
        atividadeEncerrada: encerrado, atividadeEncerradaEm: encerrado ? estado!.encerradoEm : null,
        atividadeEncerradaPor: encerrado ? estado!.encerradoPor : null,
        ociosidadeConsolidadaEncerramentoMinutos: 0
      };
    }).sort((a, b) => b.totalLotesHoje - a.totalLotesHoje);
  }

  public getEstadoAtividadeOperador(operadorId: string): EstadoAtividadeOperador | null {
    if (!this.data.estados_atividade) this.data.estados_atividade = [];
    return this.data.estados_atividade.find(e => e.operadorId === operadorId) || null;
  }

  public getTodosEstadosAtividade(): EstadoAtividadeOperador[] {
    if (!this.data.estados_atividade) this.data.estados_atividade = [];
    return this.data.estados_atividade;
  }

  private activityStatesLoaded = false;

  // Activity transitions share one local queue and one Firestore CAS revision.
  // The legacy Firestore document/Redis cache must not be written in fresh mode.
  private activityWriteTail:Promise<void>=Promise.resolve();
  private runActivityWrite<T>(operation:()=>Promise<T>):Promise<T>{
    if(!firestoreOnlyRequested())return operation();
    const result=this.activityWriteTail.then(operation);
    this.activityWriteTail=result.then(()=>{},()=>{});
    return result;
  }
  private async commitFreshActivityState(state:EstadoAtividadeOperador):Promise<void>{
    const expected=this.freshOperationalRevisions.get('estados_atividade');
    if(expected===undefined)throw Error('FIRESTORE_OPERATIONAL_NOT_RECOVERED');
    const client=getFirestoreDb();
    if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
    const rows=[...(this.data.estados_atividade||[]).filter(row=>row.operadorId!==state.operadorId),state];
    const clean=JSON.parse(JSON.stringify(rows)) as EstadoAtividadeOperador[];
    const next=await createOperationalRepository(createFirestoreOperationalStorage(client)).replace('estados_atividade',expected,clean);
    this.freshOperationalRevisions.set('estados_atividade',next.revision);
  }
  public encerrarAtividadeOperador(params: Parameters<Database['performEncerrarAtividadeOperador']>[0]) {
    if(firestoreOnlyRequested())return this.runActivityWrite(()=>this.performEncerrarAtividadeOperador(params));
    return this.runLancamentosWrite(() => this.performEncerrarAtividadeOperador(params));
  }

  private async performEncerrarAtividadeOperador(params: {
    operadorId: string;
    usuarioResponsavel: string;
    horario?: string;
    observacao?: string;
  }): Promise<{ success: boolean; jaEncerrado?: boolean; estado: EstadoAtividadeOperador }> {
    if (!this.data.estados_atividade) this.data.estados_atividade = [];

    const now = params.horario ? new Date(params.horario) : new Date();
    const nowIso = now.toISOString();
    const nowMs = now.getTime();

    // 1. Busca estado atual do operador
    const estadoAtual = this.getEstadoAtividadeOperador(params.operadorId);

    // Proteção contra cliques repetidos / encerramento duplicado:
    // Se já estiver encerrado hoje, não calcula nem duplica nada!
    if (estadoAtual && estadoAtual.status === 'encerrado') {
      return {
        success: true,
        jaEncerrado: true,
        estado: estadoAtual
      };
    }

    // 2. Busca métrica atual do operador hoje para obter último bipe e média
    const separador = this.data.separadores.find(s => s.id === params.operadorId);
    const nomeOperador = separador?.nome || estadoAtual?.nomeOperador || 'Operador';
    
    // Obtém métricas atuais sem o encerramento
    const metricas = this.getMetricasProdutividadeOperadores();
    const metrica = metricas.find(m => m.operadorId === params.operadorId);

    let ociosidadeAdicionalConsolidadaMinutos = 0;
    const lastBipStr = metrica?.ultimoBipTimestamp || null;

    if (lastBipStr) {
      const lastBipMs = new Date(lastBipStr).getTime();
      if (!isNaN(lastBipMs) && nowMs > lastBipMs) {
        const netDiffMs = calcularTempoAtivoIntervalo(lastBipMs, nowMs);
        const netDiffMin = netDiffMs / 60000;

        const mediaMin = metrica?.mediaIntervaloMinutos || 0;
        // Regra operacional: se passou da média individual, a diferença vira ociosidade consolidada
        if (mediaMin > 0 && netDiffMin > mediaMin) {
          ociosidadeAdicionalConsolidadaMinutos = Number((netDiffMin - mediaMin).toFixed(1));
        }
      }
    }

    const novoEstado: EstadoAtividadeOperador = {
      operadorId: params.operadorId,
      nomeOperador,
      status: 'encerrado',
      encerradoEm: nowIso,
      encerradoPor: params.usuarioResponsavel || 'Supervisor',
      ultimoBipeTimestamp: lastBipStr,
      ociosidadeAdicionalConsolidadaMinutos,
      observacao: params.observacao,
      updatedAt: nowIso
    };

    if(firestoreOnlyRequested())await this.commitFreshActivityState(novoEstado);
    else await salvarEstadoAtividadeFirestore(novoEstado);
    // Atualiza na base de dados
    const existingIdx = this.data.estados_atividade.findIndex(e => e.operadorId === params.operadorId);
    if (existingIdx >= 0) {
      this.data.estados_atividade[existingIdx] = novoEstado;
    } else {
      this.data.estados_atividade.push(novoEstado);
    }

    // Persiste no Redis Upstash
    if(!firestoreOnlyRequested())setOperadorEstadoAtividade(novoEstado).catch(console.warn);

    return {
      success: true,
      estado: novoEstado
    };
  }

  public async reabrirAtividadeOperador(operadorId: string, nomeOperador?: string): Promise<EstadoAtividadeOperador> {
    return this.runActivityWrite(()=>this.performReabrirAtividadeOperador(operadorId,nomeOperador));
  }

  private async performReabrirAtividadeOperador(operadorId: string, nomeOperador?: string): Promise<EstadoAtividadeOperador> {
    if (!this.data.estados_atividade) this.data.estados_atividade = [];

    const nowIso = new Date().toISOString();
    const estado: EstadoAtividadeOperador = {
      operadorId,
      nomeOperador: nomeOperador || 'Operador',
      status: 'ativo',
      encerradoEm: null,
      encerradoPor: null,
      ultimoBipeTimestamp: nowIso,
      ociosidadeAdicionalConsolidadaMinutos: 0,
      updatedAt: nowIso
    };

    if(firestoreOnlyRequested())await this.commitFreshActivityState(estado);
    else await salvarEstadoAtividadeFirestore(estado);
    const existingIdx = this.data.estados_atividade.findIndex(e => e.operadorId === operadorId);
    if (existingIdx >= 0) {
      this.data.estados_atividade[existingIdx] = estado;
    } else {
      this.data.estados_atividade.push(estado);
    }

    if(!firestoreOnlyRequested())setOperadorEstadoAtividade(estado).catch(console.warn);

    return estado;
  }

  public getReiniciosProdutividade(): RegistroReinicioProdutividade[] {
    if (!this.data.reinicios_produtividade) this.data.reinicios_produtividade = [];
    return this.data.reinicios_produtividade;
  }

  public getReinicioAtivo(operadorId: string, targetDateStr: string): RegistroReinicioProdutividade | null {
    if (!this.data.reinicios_produtividade || this.data.reinicios_produtividade.length === 0) {
      return null;
    }

    const matching = this.data.reinicios_produtividade.filter(r => {
      if (!r) return false;
      const coversDate = targetDateStr >= r.dataInicio && targetDateStr <= r.dataFim;
      if (!coversDate) return false;

      if (r.tipoEscopo === 'todos') return true;
      if (r.colaboradorId === operadorId) return true;
      if (Array.isArray(r.colaboradoresAfetados) && r.colaboradoresAfetados.some(c => c.id === operadorId)) return true;
      return false;
    });

    if (matching.length === 0) return null;
    return matching.sort((a, b) => b.timestampReinicioMs - a.timestampReinicioMs)[0];
  }

  private freshResetWriteTail:Promise<void>=Promise.resolve();
  public reiniciarMetricasProdutividade(params: Parameters<Database['performReiniciarMetricasProdutividade']>[0]) {
    if(firestoreOnlyRequested()){
      const result=this.freshResetWriteTail.then(()=>this.performReiniciarMetricasProdutividade(params));
      this.freshResetWriteTail=result.then(()=>{},()=>{});
      return result;
    }
    return this.runLancamentosWrite(()=>this.performReiniciarMetricasProdutividade(params));
  }
  private async performReiniciarMetricasProdutividade(params: {
    colaboradorId: string; // 'todos' ou ID específico
    periodo: 'hoje' | 'esta_semana';
    adminEmail: string;
    adminNome: string;
    motivo?: string;
  }): Promise<RegistroReinicioProdutividade> {

    if (!this.data.reinicios_produtividade) {
      this.data.reinicios_produtividade = [];
    }

    const now = new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    const weekBounds = getSaoPauloWeekBoundaries(nowMs);
    const dataInicio = params.periodo === 'hoje' ? weekBounds.todayDateStr : weekBounds.mondayDateStr;
    const dataFim = weekBounds.todayDateStr;

    // Resolve the reset scope from authoritative Firestore data in fresh mode.
    let separadoresParaReinicio=this.data.separadores;
    if(firestoreOnlyRequested()){
      const client=getFirestoreDb();
      if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const snapshot=await createOperationalRepository(createFirestoreOperationalStorage(client)).load('separadores');
      separadoresParaReinicio=snapshot.rows as Separador[];
    }
    // Determina colaboradores afetados
    let colaboradoresAfetados: Array<{ id: string; nome: string }> = [];
    if (params.colaboradorId === 'todos') {
      const activeSeps = separadoresParaReinicio.filter(s => s.ativo);
      colaboradoresAfetados = activeSeps.map(s => ({ id: s.id, nome: s.nome }));
    } else {
      const sep = separadoresParaReinicio.find(s => s.id === params.colaboradorId);
      if (!sep) {
        throw new Error(`Colaborador com ID ${params.colaboradorId} não encontrado.`);
      }
      colaboradoresAfetados = [{ id: sep.id, nome: sep.nome }];
    }

    const reinicioRecord: RegistroReinicioProdutividade = {
      id: `reinicio_${nowMs}_${Math.floor(Math.random() * 10000)}`,
      periodo: params.periodo,
      dataInicio,
      dataFim,
      tipoEscopo: params.colaboradorId === 'todos' ? 'todos' : 'individual',
      colaboradorId: params.colaboradorId === 'todos' ? null : params.colaboradorId,
      colaboradoresAfetados,
      timestampReinicio: nowIso,
      timestampReinicioMs: nowMs,
      adminEmail: params.adminEmail,
      adminNome: params.adminNome,
      motivo: params.motivo || 'Reinício operacional de indicadores',
      criadoEm: nowIso
    };

    const affected=new Set(colaboradoresAfetados.map(c=>c.id));
    if(firestoreOnlyRequested()){
      const names=['tempos_operacao','reinicios_produtividade','estados_atividade','separadores'] as const;
      const client=getFirestoreDb();
      if(!client)throw Error('FIRESTORE_OPERATIONAL_UNAVAILABLE');
      const repository=createOperationalRepository(createFirestoreOperationalStorage(client));
      const snapshots=await Promise.all(names.map(name=>repository.load(name)));
      const revisions=snapshots.map(snapshot=>snapshot.revision);
      const currentTimes=snapshots[0].rows as TempoOperacao[];
      const currentResets=snapshots[1].rows as RegistroReinicioProdutividade[];
      const currentStates=snapshots[2].rows as EstadoAtividadeOperador[];
      // Abort if the roster changed after scope selection; the commit also CAS-protects it.
      if(JSON.stringify(snapshots[3].rows)!==JSON.stringify(separadoresParaReinicio))throw Error('FIRESTORE_OPERATIONAL_RESET_SCOPE_MISMATCH');
      const removedTimeIds=currentTimes.filter(record=>{
        const timestamp=Date.parse(record.timestampConfirmacao);
        if(!Number.isFinite(timestamp))throw Error('FIRESTORE_OPERATIONAL_INVALID_TIME');
        const day=getBrazilLocalTime(new Date(timestamp)).date;
        return timestamp<=nowMs&&day>=dataInicio&&day<=dataFim&&affected.has(record.operadorId);
      }).map(record=>record.id);
      const committed=await repository.prepareResetAndCommit({
        expectedRevisions:{tempos_operacao:revisions[0]!,reinicios_produtividade:revisions[1]!,estados_atividade:revisions[2]!,separadores:revisions[3]!},
        times:currentTimes,resets:currentResets,states:currentStates,separadores:snapshots[3].rows,
        resetRecord:reinicioRecord as unknown as Record<string,unknown>,removedTimeIds,affectedOperatorIds:[...affected],updatedAt:nowIso
      });
      for(const name of names)this.freshOperationalRevisions.set(name,committed[name].revision);
      this.data.tempos_operacao=committed.tempos_operacao.rows as typeof this.data.tempos_operacao;
      this.data.reinicios_produtividade=committed.reinicios_produtividade.rows as RegistroReinicioProdutividade[];
      this.data.estados_atividade=committed.estados_atividade.rows as EstadoAtividadeOperador[];
      this.data.separadores=committed.separadores.rows as Separador[];
      return reinicioRecord;
    }
    if(firebasePrimaryTarget()){ 
      const ids=(this.data.tempos_operacao||[]).filter(record=>{
        const timestamp=Date.parse(record.timestampConfirmacao),day=getBrazilLocalTime(new Date(timestamp)).date;
        return timestamp<=nowMs&&day>=dataInicio&&day<=dataFim&&affected.has(record.operadorId);
      }).map(record=>record.id);
      const states=(this.data.estados_atividade||[]).filter(e=>affected.has(e.operadorId)).map(e=>({...e,status:'ativo',encerradoEm:null,encerradoPor:null,ociosidadeAdicionalConsolidadaMinutos:0,updatedAt:nowIso}));
      await resetMigratedMetrics(reinicioRecord,ids,states,[...affected]);
    }else{
    // O marcador preserva o corte dos relatórios derivados de lançamentos operacionais.
    // Os tempos originais são removidos fisicamente, antes de confirmar sucesso.
    await excluirTemposOperacaoFirestore({
      inicio: new Date(`${dataInicio}T00:00:00-03:00`).toISOString(),
      fimExclusivo: new Date(nowMs + 1).toISOString(),
      operadorId: params.colaboradorId === 'todos' ? undefined : params.colaboradorId
    });
    await saveDocumentToFirestore('reinicios_produtividade', reinicioRecord.id, reinicioRecord);
    }
    this.data.tempos_operacao = (this.data.tempos_operacao || []).filter(record => {
      const timestamp = Date.parse(record.timestampConfirmacao);
      const day = getBrazilLocalTime(new Date(timestamp)).date;
      return !(timestamp <= nowMs && day >= dataInicio && day <= dataFim &&
        (params.colaboradorId === 'todos' || record.operadorId === params.colaboradorId));
    });
    this.data.reinicios_produtividade.unshift(reinicioRecord);

    // 2. Limpa cache de último bipe e encerramento para os colaboradores afetados
    for (const c of colaboradoresAfetados) {
      try{await clearOperadorUltimoBip(c.id);}catch{console.warn('[Métricas] Limpeza do cache auxiliar adiada; reinício durável preservado.');}

      if (this.data.estados_atividade) {
        const est = this.data.estados_atividade.find(e => e.operadorId === c.id);
        if (est) {
          est.status = 'ativo';
          est.encerradoEm = null;
          est.encerradoPor = null;
          est.ociosidadeAdicionalConsolidadaMinutos = 0;
          est.updatedAt = nowIso;
        }
      }
    }

    await confirmarExclusaoMetricasUpstash(this.data.tempos_operacao, this.data.reinicios_produtividade, {
      corte_metricas_data: this.data.corte_metricas_data || '',
      exclusoes_metricas_antigas: this.data.exclusoes_metricas_antigas || []
    });

    this.persist();
    return reinicioRecord;
  }
  public async excluirIntervalosProdutividade(params: {
    operadorId: string;
    dataInicio: string;
    dataFim: string;
    intervaloId?: string;
    administradorId: string;
  }): Promise<{ quantidade: number }> {
    const administrador = this.data.supervisores.find(
      pessoa => pessoa.id === params.administradorId
    );

    if (!administrador || administrador.role !== 'administrador') {
      throw new Error('Somente administradores podem apagar intervalos.');
    }

    const dataValida = (valor: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;

      const data = new Date(`${valor}T12:00:00Z`);

      return Number.isFinite(data.getTime()) &&
        data.toISOString().slice(0, 10) === valor;
    };

    if (
      !dataValida(params.dataInicio) ||
      !dataValida(params.dataFim) ||
      params.dataInicio > params.dataFim
    ) {
      throw new Error('Período de exclusão inválido.');
    }

    if (
      !params.operadorId ||
      params.operadorId === 'todos' ||
      !this.data.separadores.some(
        pessoa => pessoa.id === params.operadorId
      )
    ) {
      throw new Error('Selecione um colaborador válido.');
    }

    await this.atualizarExclusoesIntervalos();

    const relatorio = this.getRelatorioHistoricoBipes({
      periodo: 'personalizado',
      dataInicio: params.dataInicio,
      dataFim: params.dataFim,
      operadorId: params.operadorId
    });

    const colaborador = relatorio.separadores.find(
      pessoa => pessoa.operadorId === params.operadorId
    );

    const intervalos = (colaborador?.intervalos || []).filter(
      intervalo => !params.intervaloId ||
        intervalo.id === params.intervaloId
    );

    if (intervalos.length === 0) {
      return { quantidade: 0 };
    }

    const excluidoEm = new Date().toISOString();

    const registros = intervalos.map(intervalo => ({
      operadorId: params.operadorId,
      intervaloId: intervalo.id,
      excluidoEm,
      administradorId: administrador.id
    }));

    let created=registros.length;
    if(firestoreOnlyRequested()){
      const client=getFirestoreDb();
      if(!client)throw Error('FIRESTORE_EXCLUSIONS_UNAVAILABLE');
      const result=await createIntervalExclusionsRepository(createFirestoreIntervalExclusionStore(client)).append(registros);
      created=result.created;
    }else{
      await salvarExclusoesIntervalos(registros);
    }

    for (const registro of registros) {
      this.intervalosExcluidos.add(
        JSON.stringify([
          registro.operadorId,
          registro.intervaloId
        ])
      );
    }

    return { quantidade: created };
  }

  public getPreviaExclusaoMetricasAntigas(dataCorte: string): PreviaExclusaoMetricasAntigasResponse {
    const formatDateBR = (isoDate: string) => {
      if (!isoDate || !isoDate.includes('-')) return isoDate;
      const [y, m, d] = isoDate.split('-');
      return `${d}/${m}/${y}`;
    };

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataCorte)) {
      throw new Error('Data de corte inválida. Formato esperado: AAAA-MM-DD');
    }

    // 1. Tempos de operação que serão purgados (< dataCorte)
    const temposParaExcluir = (this.data.tempos_operacao || []).filter(t => {
      if (!t.timestampConfirmacao) return false;
      const dt = getBrazilLocalTime(new Date(t.timestampConfirmacao));
      return dt.date < dataCorte;
    });

    // 2. Coleta de datas mínimas e máximas afetadas
    let minDate: string | null = null;
    let maxDate: string | null = null;
    const updateMinMax = (d: string) => {
      if (!minDate || d < minDate) minDate = d;
      if (!maxDate || d > maxDate) maxDate = d;
    };

    for (const t of temposParaExcluir) {
      const dt = getBrazilLocalTime(new Date(t.timestampConfirmacao));
      updateMinMax(dt.date);
    }

    // 3. Verifica também lançamentos históricos que geravam intervalos antes de dataCorte
    const lancamentosAntes = (this.data.lancamentos || []).filter(l => {
      if (!l.data) return false;
      const dt = getBrazilLocalTime(new Date(l.data));
      return dt.date < dataCorte;
    });

    for (const l of lancamentosAntes) {
      const dt = getBrazilLocalTime(new Date(l.data));
      updateMinMax(dt.date);
    }

    // 4. Calcula quantidade de intervalos de histórico afetados
    let intervalosHistoricoCount = 0;
    const operadoresAfetadosSet = new Set<string>();

    for (const t of temposParaExcluir) {
      if (t.operadorId) operadoresAfetadosSet.add(t.operadorId);
    }
    for (const l of lancamentosAntes) {
      if (l.separador_id) operadoresAfetadosSet.add(l.separador_id);
    }

    if (minDate && maxDate) {
      try {
        const relatorioPrevia = this.getRelatorioHistoricoBipes({
          periodo: 'personalizado',
          dataInicio: minDate,
          dataFim: maxDate,
          operadorId: 'todos'
        });
        intervalosHistoricoCount = relatorioPrevia.totalIntervalosValidosGeral || 0;
      } catch (err) {
        console.warn('Aviso calculando prévia de intervalos históricos:', err);
      }
    }

    const temposCount = temposParaExcluir.length;
    const totalRegistros = temposCount + intervalosHistoricoCount;
    const temRegistros = totalRegistros > 0;

    return {
      dataCorte,
      dataCorteFormatada: formatDateBR(dataCorte),
      periodoAfetado: minDate && maxDate ? { inicio: minDate, fim: maxDate } : null,
      temposOperacaoCount: temposCount,
      intervalosHistoricoCount,
      totalRegistros,
      operadoresAfetadosCount: operadoresAfetadosSet.size,
      mensagemDependencia: 'Os lançamentos operacionais de caixas, pedidos, cadastros e o Ranking de Desempenho permanecerão 100% preservados. Somente os intervalos e tempos de operação anteriores a essa data serão removidos desta funcionalidade.',
      temRegistros
    };
  }

  public async excluirMetricasAntigas(params: {
    dataCorte: string;
    usuarioNome: string;
    usuarioEmail: string;
    usuarioCargo: string;
  }): Promise<ExcluirMetricasAntigasResponse> {
    const formatDateBR = (isoDate: string) => {
      if (!isoDate || !isoDate.includes('-')) return isoDate;
      const [y, m, d] = isoDate.split('-');
      return `${d}/${m}/${y}`;
    };

    const previa = this.getPreviaExclusaoMetricasAntigas(params.dataCorte);

    await excluirTemposOperacaoFirestore({ fimExclusivo: new Date(`${params.dataCorte}T00:00:00-03:00`).toISOString() });
    await saveDocumentToFirestore('config', 'metricas_controle', { corte_metricas_data: this.data.corte_metricas_data && this.data.corte_metricas_data > params.dataCorte ? this.data.corte_metricas_data : params.dataCorte });

    // 1. Purga fisicamente tempos_operacao anteriores à data de corte
    const antesCount = (this.data.tempos_operacao || []).length;
    this.data.tempos_operacao = (this.data.tempos_operacao || []).filter(t => {
      if (!t.timestampConfirmacao) return false;
      const dt = getBrazilLocalTime(new Date(t.timestampConfirmacao));
      return dt.date >= params.dataCorte;
    });
    const purgedTempos = antesCount - this.data.tempos_operacao.length;

    // 2. Define o marco de corte para relatórios históricos de bipes
    if (!this.data.corte_metricas_data || params.dataCorte > this.data.corte_metricas_data) {
      this.data.corte_metricas_data = params.dataCorte;
    }

    // 3. Purga reinícios de produtividade antigos anteriores à data de corte
    if (this.data.reinicios_produtividade && this.data.reinicios_produtividade.length > 0) {
      this.data.reinicios_produtividade = this.data.reinicios_produtividade.filter(r => {
        return r.dataFim >= params.dataCorte;
      });
    }

    const totalExcluido = previa.totalRegistros > 0 ? previa.totalRegistros : purgedTempos;

    // 4. Cria registro oficial de auditoria
    const auditRecord: RegistroExclusaoMetricasAntigas = {
      id: `excl_metricas_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      dataOperacao: new Date().toISOString(),
      dataCorte: params.dataCorte,
      usuarioNome: params.usuarioNome,
      usuarioEmail: params.usuarioEmail,
      usuarioCargo: params.usuarioCargo,
      quantidadeRegistrosExcluidos: totalExcluido,
      periodoAfetado: previa.periodoAfetado,
      totalTemposOperacaoExcluidos: purgedTempos,
      totalIntervalosHistoricoExcluidos: previa.intervalosHistoricoCount,
      totalColaboradoresAfetados: previa.operadoresAfetadosCount,
      criadoEm: new Date().toISOString()
    };

    if (!this.data.exclusoes_metricas_antigas) {
      this.data.exclusoes_metricas_antigas = [];
    }
    this.data.exclusoes_metricas_antigas.unshift(auditRecord);

    // 5. Persiste localmente
    this.persist();

    // Falha de persistência retorna erro, nunca sucesso aparente.
    await saveDocumentToFirestore('exclusoes_metricas_antigas', auditRecord.id, auditRecord);
    await confirmarExclusaoMetricasUpstash(this.data.tempos_operacao, this.data.reinicios_produtividade || [], {
      corte_metricas_data: this.data.corte_metricas_data,
      exclusoes_metricas_antigas: this.data.exclusoes_metricas_antigas
    });

    return {
      success: true,
      quantidadeExcluida: totalExcluido,
      dataCorte: params.dataCorte,
      audit: auditRecord,
      message: `${totalExcluido} registros de métricas anteriores a ${formatDateBR(params.dataCorte)} foram excluídos com sucesso. Lançamentos, caixas e pedidos foram preservados integralmente.`
    };
  }

  public getExclusoesMetricasAntigas(): RegistroExclusaoMetricasAntigas[] {
    return this.data.exclusoes_metricas_antigas || [];
  }

  private intervaloAposCorte(timestamp: number): boolean {
    const corte = this.data.corte_metricas_data;
    if (!corte || getBrazilLocalTime(new Date(timestamp)).date >= corte) return true;
    const auditorias = (this.data.exclusoes_metricas_antigas || [])
      .filter(a => a.dataCorte === corte)
      .map(a => Date.parse(a.dataOperacao || a.criadoEm))
      .filter(Number.isFinite);
    // Sem auditoria não há como distinguir dado antigo de novo: preserva o bloqueio.
    return auditorias.length > 0 && timestamp > Math.max(...auditorias);
  }

  public getRelatorioHistoricoBipes(params: {
    periodo?: PeriodoHistoricoBipes;
    dataInicio: string;
    dataFim: string;
    operadorId?: string;
    limiarMinutos?: number;
  }, context?: ReturnType<Database['buildOperationReportContext']>): RelatorioHistoricoBipesResponse {
    this.requireLancamentosReady();
    context=context||this.buildOperationReportContext();
    const limiar = params.limiarMinutos && params.limiarMinutos >= 5
      ? params.limiarMinutos
      : (this.getConfigTemposOperacao().limiarPausaProlongadaMinutos || 60);

    const startDate = params.dataInicio;
    const endDate = params.dataFim;

    const formatDur = (minutos: number | undefined | null): string => {
      if (minutos === undefined || minutos === null || isNaN(minutos) || minutos < 0) {
        return 'Sem dados para calcular';
      }
      if (minutos === 0) return '0 min';
      const totalSec = Math.round(minutos * 60);
      if (totalSec < 60) return `${totalSec} s`;
      const totalMin = Math.floor(totalSec / 60);
      const sec = totalSec % 60;
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      if (h > 0) {
        if (m === 0) return sec > 0 ? `${h} h ${sec} s` : `${h} h`;
        return sec > 0 ? `${h} h ${m} min ${sec} s` : `${h} h ${m} min`;
      }
      return sec > 0 ? `${m} min ${sec} s` : `${m} min`;
    };

    // Filtra separadores a incluir
    let targetSeparadores = this.data.separadores;
    if (params.operadorId && params.operadorId !== 'todos') {
      targetSeparadores = targetSeparadores.filter(s => s.id === params.operadorId);
    }

    const separadoresResumo: ResumoHistoricoBipesSeparador[] = [];

    let totalLotesGeral = 0;
    let totalIntervalosValidosGeral = 0;
    let somaMsValidosGeral = 0;
    let somaOciosoGeralMinutos = 0;

    for (const sep of targetSeparadores) {
      const opLaunches=context.launches.get(sep.id)||[];
      const opOperations=context.operations.get(sep.id)||[];
      const deletedTimes=context.deletedTimes.get(sep.id)||[];
      // 1. Coleta todos os bipes do separador no período a partir de lancamentos e tempos_operacao
      interface RawBipe {
        id: string;
        loteId: string;
        timestamp: number;
        dateStr: string; // YYYY-MM-DD em SP
        timeStr: string; // HH:mm:ss em SP
      }

      const bipesMap = new Map<string, RawBipe>();

      const confirmedByBox = new Map(opLaunches
        .filter(l => l.loteConfirmacaoId && l.loteConfirmadoEm)
        .map(l => [l.caixa, l]));
      const confirmationIds = new Set([...confirmedByBox.values()].map(l => l.loteConfirmacaoId));

      // A. Coleta dos lançamentos
      if (Array.isArray(this.data.lancamentos)) {
        for (const lanc of opLaunches) {
          if (!lanc.data || lanc.pickingSemHorario) continue;
          const confirmationTime = lanc.loteConfirmadoEm || lanc.data;
          const dt = context.local(new Date(confirmationTime).getTime());
          if (dt.date >= startDate && dt.date <= endDate) {
            const ts = new Date(confirmationTime).getTime();
            if (!isNaN(ts) && ts > 0) {
              const key = lanc.loteConfirmacaoId ? `confirmed:${lanc.loteConfirmacaoId}` : `${lanc.caixa || lanc.pedido}_${Math.floor(ts / 2000)}`;
              bipesMap.set(key, {
                id: lanc.id,
                loteId: lanc.loteConfirmacaoId || lanc.caixa || lanc.pedido || 'Lote',
                timestamp: ts,
                dateStr: dt.date,
                timeStr: dt.time
              });
            }
          }
        }
      }

      // B. Coleta de tempos_operacao
      if (Array.isArray(this.data.tempos_operacao)) {
        for (const top of opOperations) {
          if (context.deleted.has(top) || !top.timestampConfirmacao) continue;
          const dt = context.local(new Date(top.timestampConfirmacao).getTime());
          if (dt.date >= startDate && dt.date <= endDate) {
            const ts = new Date(top.timestampConfirmacao).getTime();
            if (!isNaN(ts) && ts > 0) {
              const confirmationId = confirmationIds.has(top.loteId) ? top.loteId : confirmedByBox.get(top.loteId)?.loteConfirmacaoId;
              const key = confirmationId ? `confirmed:${confirmationId}` : `${top.loteId}_${Math.floor(ts / 2000)}`;
              if (!bipesMap.has(key)) {
                bipesMap.set(key, {
                  id: top.id,
                  loteId: top.loteId || 'Lote',
                  timestamp: ts,
                  dateStr: dt.date,
                  timeStr: dt.time
                });
              }
            }
          }
        }
      }

      // Verifica reinício de produtividade para o separador no período consultado
      let reinicioSep: RegistroReinicioProdutividade | null = null;
      if (this.data.reinicios_produtividade && this.data.reinicios_produtividade.length > 0) {
        const matches = this.data.reinicios_produtividade.filter(r => {
          if (!r) return false;
          const affects = r.tipoEscopo === 'todos' || r.colaboradorId === sep.id || (Array.isArray(r.colaboradoresAfetados) && r.colaboradoresAfetados.some(c => c.id === sep.id));
          if (!affects) return false;
          // Verifica se o período do reinício sobrepõe [startDate, endDate]
          return r.dataInicio <= endDate && r.dataFim >= startDate;
        });
        if (matches.length > 0) {
          reinicioSep = matches.sort((a, b) => b.timestampReinicioMs - a.timestampReinicioMs)[0];
        }
      }

      const allBipes = Array.from(bipesMap.values()).sort((a, b) => a.timestamp - b.timestamp);
      // Lotes contabilizados: se houve reinício no período, apenas bipes posteriores ao reinício contam
      const bipesContabilizados = reinicioSep
        ? allBipes.filter(b => b.timestamp >= reinicioSep!.timestampReinicioMs)
        : allBipes;
      const totalLotes = bipesContabilizados.length;
      totalLotesGeral += totalLotes;

      // Agrupa bipes por dia para nunca cruzar a virada do dia ou períodos fora da jornada
      const bipesPorDia = new Map<string, RawBipe[]>();
      for (const b of allBipes) {
        const arr = bipesPorDia.get(b.dateStr) || [];
        arr.push(b);
        bipesPorDia.set(b.dateStr, arr);
      }

      const diasComAtividade = bipesPorDia.size;

      // 2. Constrói intervalos entre bipes consecutivos para cada dia
      const intervalos: DetalheIntervaloBipe[] = [];

      for (const [dayStr, dayBipes] of bipesPorDia.entries()) {
        if (dayBipes.length < 2) continue;
        const boundaries = getSaoPauloDayBoundaries(dayBipes[0].timestamp);
        const earlyLunchBeep = dayBipes.find(b => b.timestamp >= boundaries.lunchStartMs && b.timestamp < boundaries.lunchAutoResumeMs);
        const pausasSupervisaoSegmentos=(context.pauses.get(sep.id)?.get(dayStr)||[]).map(to=>({
          inicioMs:parseHoraToMs(dayStr,to.hora_inicio),fimMs:to.hora_fim?parseHoraToMs(dayStr,to.hora_fim):null,tipo:to.tipo
        })).filter(p=>p.inicioMs>0);

        for (let i = 1; i < dayBipes.length; i++) {
          const prev = dayBipes[i - 1];
          const curr = dayBipes[i];
          const intervaloId = `int_${dayStr}_${prev.id}_${curr.id}`;

if (
  this.intervalosExcluidos.has(
    JSON.stringify([sep.id, intervaloId])
  )
) {
  continue;
}
          if (!context.afterCut(prev.timestamp,prev.dateStr) || !context.afterCut(curr.timestamp,curr.dateStr)) continue;
          // Never bridge the time occupied by an explicitly deleted confirmation.
          if(context.hasDeletedBetween(deletedTimes,prev.timestamp,curr.timestamp))continue;
          const rawDiffMs = curr.timestamp - prev.timestamp;
          if (rawDiffMs <= 0) continue;

          // Cálculo unificado com desconto de almoço, parada 16:40 e pausas da supervisão (sobreposições unificadas)
          const calc = calcularIntervaloComPausas({
            startMs: prev.timestamp,
            endMs: curr.timestamp,
            primeiroBipeAlmocoMs: earlyLunchBeep ? earlyLunchBeep.timestamp : null,
            pausasSupervisao: pausasSupervisaoSegmentos,
            descontarParada1640: false
          });

          const isPreReinicio = Boolean(reinicioSep && (prev.timestamp < reinicioSep.timestampReinicioMs || curr.timestamp < reinicioSep.timestampReinicioMs));

          let classificacao: DetalheIntervaloBipe['classificacao'] = 'valido';
          let classificacaoLabel = 'Válido para a média';
          if (isPreReinicio) {
            classificacao = 'desconsiderado';
            classificacaoLabel = 'Anterior ao reinício dos indicadores';

          }

          let motivoClassificacao = 'Intervalo padrão de produção';
          if (isPreReinicio) {
            motivoClassificacao = `Desconsiderado após reinício dos indicadores por ${reinicioSep!.adminNome}`;
          } else if (calc.pausasDescontadasMs > 0) {
            motivoClassificacao = `Pausas descontadas: ${calc.pausasDescontadasFormatado}`;
          }

          intervalos.push({
            id: intervaloId,
            data: dayStr,
            operadorId: sep.id,
            nomeOperador: sep.nome,
            loteId: curr.loteId,
            loteAnteriorId: prev.loteId,
            horarioBipeAnterior: prev.timeStr,
            horarioBipeSeguinte: curr.timeStr,
            tempoEntreBipesMs: calc.tempoEntreBipesMs,
            tempoEntreBipesMinutos: calc.tempoEntreBipesMinutos,
            tempoEntreBipesFormatado: calc.tempoEntreBipesFormatado,
            pausasDescontadasMs: calc.pausasDescontadasMs,
            pausasDescontadasMinutos: calc.pausasDescontadasMinutos,
            pausasDescontadasFormatado: calc.pausasDescontadasFormatado,
            intervaloDescontadoMs: calc.intervaloDescontadoMs,
            intervaloDescontadoMinutos: calc.intervaloDescontadoMinutos,
            intervaloDescontadoFormatado: calc.intervaloDescontadoFormatado,
            intervaloMs: calc.intervaloDescontadoMs,
            intervaloMinutos: calc.intervaloDescontadoMinutos,
            intervaloFormatado: calc.intervaloDescontadoFormatado,
            tempoOciosoAtribuidoMinutos: 0,
            tempoOciosoAtribuidoFormatado: '0 min',
            classificacao,
            classificacaoLabel,
          entraNaMedia: !isPreReinicio,
            entraNoOcioso: false,
            motivoClassificacao
          });
        }
      }

      // 3. Calcula a média dos intervalos válidos concluídos:
      // média = soma dos intervalos operacionais válidos concluídos ÷ quantidade desses intervalo

const validIntervals = intervalos.filter(it => it.entraNaMedia);
const totalIntervalosValidos = validIntervals.length;
totalIntervalosValidosGeral += totalIntervalosValidos;

      let mediaIntervaloMinutos = 0;
      let tempoAtivoTotalMinutos = 0;
      if (totalIntervalosValidos > 0) {
        const sumValidMs = validIntervals.reduce((acc, curr) => acc + curr.intervaloDescontadoMs, 0);
        somaMsValidosGeral += sumValidMs;
      mediaIntervaloMinutos = sumValidMs / totalIntervalosValidos / 60000;
tempoAtivoTotalMinutos = sumValidMs / 60000;

      }
      const tempoAtivoTotalFormatado = formatDur(tempoAtivoTotalMinutos);

      const totalTempoEntreBipesMinutos = intervalos.reduce((acc, it) => acc + it.tempoEntreBipesMs, 0) / 60000;
      const totalPausasDescontadasMinutos = intervalos.reduce((acc, it) => acc + it.pausasDescontadasMs, 0) / 60000;

     
let opLancamentosPeriodo = opLaunches.filter(l => {

  const dataReferencia = l.loteConfirmadoEm || l.data;
  if (!dataReferencia) return false;

  const dataConfirmacao = new Date(dataReferencia);
  if (Number.isNaN(dataConfirmacao.getTime())) return false;

  const dStr = context.local(dataConfirmacao.getTime()).date;

  return dStr >= startDate && dStr <= endDate;
});

      if (reinicioSep) {
      
opLancamentosPeriodo = opLancamentosPeriodo.filter(
  l => new Date(l.loteConfirmadoEm || l.data).getTime() >= reinicioSep!.timestampReinicioMs
);
}
      const totalCaixas = opLancamentosPeriodo.length;
      const totalItens = opLancamentosPeriodo.reduce((acc, l) => acc + (l.pedidoPendente ? 0 : (Number(l.itens) || 1)), 0);

      let temDados = true;
      let motivoSemDados: string | undefined;

      if (totalLotes === 0) {
        temDados = false;
        motivoSemDados = reinicioSep ? 'Indicadores reiniciados no período' : 'Sem bipes no período';
      } else if (totalLotes === 1) {
        temDados = false;
        motivoSemDados = 'Dados insuficientes';
      } else if (totalIntervalosValidos === 0) {
        temDados = false;
        motivoSemDados = 'Sem intervalos válidos no período';
      }

    const lotesConfirmados = resumirLotesConfirmados(opLancamentosPeriodo);
      // Não reutiliza um grupo antigo quando o lançamento mais recente não tem vínculo.
      const ultimoRegistro = [...opLancamentosPeriodo].sort((a, b) =>
        Date.parse(b.createdAt || b.data) - Date.parse(a.createdAt || a.data))[0];
      const ultimoLoteConfirmado = ultimoRegistro?.loteConfirmacaoId
        ? lotesConfirmados.find(l => l.id === ultimoRegistro.loteConfirmacaoId)
        : undefined;

      separadoresResumo.push({
        lotesConfirmados,
        ultimoLoteConfirmado,
        operadorId: sep.id,
        nomeOperador: sep.nome,
        totalLotes,
        totalCaixas,
        totalItens,
        totalIntervalosValidos,
        mediaIntervaloMinutos,
        mediaIntervaloFormatada: totalIntervalosValidos > 0 ? formatDur(mediaIntervaloMinutos) : (motivoSemDados || 'Dados insuficientes'),
        tempoAtivoTotalMinutos,
        tempoAtivoTotalFormatado,
        totalTempoEntreBipesMinutos,
        totalTempoEntreBipesFormatado: formatDur(totalTempoEntreBipesMinutos),
        totalPausasDescontadasMinutos,
        totalPausasDescontadasFormatado: formatDur(totalPausasDescontadasMinutos),
        tempoOciosoTotalMinutos: 0,
        tempoOciosoTotalFormatado: '0 min',
        temDados,
        motivoSemDados,
        diasComAtividade,
        intervalos: intervalos.reverse(), // mais recentes primeiro
        reinicioAplicado: reinicioSep ? {
          data: reinicioSep.timestampReinicio,
          admin: reinicioSep.adminNome,
          periodo: reinicioSep.periodo
        } : undefined,
        totalLotesOriginais: allBipes.length
      });
    }

    // Ordena separadores: primeiro os que mais biparam, depois por ritmo
    separadoresResumo.sort((a, b) => {
      if (b.totalLotes !== a.totalLotes) return b.totalLotes - a.totalLotes;
      return a.mediaIntervaloMinutos - b.mediaIntervaloMinutos;
    });

    let mediaGeralMinutos = 0;
    if (totalIntervalosValidosGeral > 0) {

mediaGeralMinutos = somaMsValidosGeral / totalIntervalosValidosGeral / 60000;

    }

    const totalCaixasGeral = separadoresResumo.reduce((acc, s) => acc + (s.totalCaixas || 0), 0);
    const totalItensGeral = separadoresResumo.reduce((acc, s) => acc + (s.totalItens || 0), 0);

    const periodoLabels: Record<string, string> = {
      hoje: 'Hoje',
      ontem: 'Ontem',
      esta_semana: 'Esta Semana',
      semana_anterior: 'Semana Anterior',
      este_mes: 'Este Mês',
      mes_anterior: 'Mês Anterior',
      data_especifica: `Data Específica (${startDate})`,
      personalizado: `Período Personalizado (${startDate} a ${endDate})`
    };

    return {
      periodo: params.periodo || 'hoje',
      periodoLabel: periodoLabels[params.periodo || 'hoje'] || 'Período',
      dataInicio: startDate,
      dataFim: endDate,
      limiarMinutos: limiar,
      totalLotesGeral,
      totalCaixasGeral,
      totalItensGeral,
      totalIntervalosValidosGeral,
      mediaGeralMinutos,
      mediaGeralFormatada: totalIntervalosValidosGeral > 0 ? formatDur(mediaGeralMinutos) : 'Sem intervalos válidos',
      totalTempoEntreBipesGeralMinutos: Number((separadoresResumo.reduce((acc, s) => acc + (s.totalTempoEntreBipesMinutos || 0), 0)).toFixed(1)),
      totalTempoEntreBipesGeralFormatado: formatDur(separadoresResumo.reduce((acc, s) => acc + (s.totalTempoEntreBipesMinutos || 0), 0)),
      totalPausasDescontadasGeralMinutos: Number((separadoresResumo.reduce((acc, s) => acc + (s.totalPausasDescontadasMinutos || 0), 0)).toFixed(1)),
      totalPausasDescontadasGeralFormatado: formatDur(separadoresResumo.reduce((acc, s) => acc + (s.totalPausasDescontadasMinutos || 0), 0)),
      tempoAtivoTotalGeralMinutos: Number((somaMsValidosGeral / 60000).toFixed(1)),
      tempoAtivoTotalGeralFormatado: formatDur(somaMsValidosGeral / 60000),
      tempoOciosoTotalGeralMinutos: 0,
      tempoOciosoTotalGeralFormatado: '0 min',
      separadores: separadoresResumo
    };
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
    if (typeof newPath !== 'string' || newPath.length > 1000) throw Object.assign(new Error('Caminho de rede inválido.'), { status: 400 });
    const cleaned = newPath.trim() || DEFAULT_NETWORK_PATH;
    this.saveNetworkConfig({ networkPath: cleaned, lastSync: new Date().toISOString() });
    return { success: true, networkPath: cleaned };
  }

  public syncToNetwork(customTarget?: string): { success: boolean; targetPath: string; syncedAt: string; size: number; wroteToDirectPath: boolean } {
    if (customTarget !== undefined && (typeof customTarget !== 'string' || customTarget.length > 1000)) throw Object.assign(new Error('Caminho de rede inválido.'), { status: 400 });
    const target = customTarget || this.getSavedNetworkPath();
    const now = new Date().toISOString();
    
    // Always create a snapshot in local data directory
    this.ensureDataDir();
    const snapshotPath = path.join(DATA_DIR, 'database_network_backup.json');
    const jsonStr = JSON.stringify(this.data, null, 2);
    fs.writeFileSync(snapshotPath, jsonStr, { encoding: 'utf-8', mode: 0o600 });

    // Attempt direct write if mounted locally (e.g. on Windows with F: drive)
    let wroteToDirectPath = false;
    try {
      if (!this.canWriteNetworkTarget(target)) throw new Error('Destino externo não configurado no servidor.');
      const targetDir = path.dirname(target);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      fs.writeFileSync(target, jsonStr, { encoding: 'utf-8', mode: 0o600 });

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
      targetPath: wroteToDirectPath ? target : 'Cópia no servidor',
      wroteToDirectPath,
      syncedAt: now,
      size: Buffer.byteLength(jsonStr, 'utf-8')
    };
  }

  public getFullDatabase(): DatabaseSchema {
    return this.data;
  }

  private async performRestoreFullDatabase(imported: Partial<DatabaseSchema>): Promise<{ success: boolean; restoredCounts: Record<string, number> }> {
    if(redisPrimaryEnabled())throw Object.assign(Error('Operação destrutiva suspensa na contingência Redis.'),{statusCode:503});
    if (!imported || typeof imported !== 'object') {
      throw new Error('Conteúdo inválido para restauração de banco de dados');
    }

    if (Array.isArray(imported.caixas_base)) {
      await this.refreshCaixasPendentes();
      if (this.pendingCaixas.length) throw new Error('Concilie a importação pendente antes de restaurar a Base Geral.');
    }
    if (this.contingenciaAtiva()) throw new Error('Restauração bloqueada durante a contingência de lançamentos.');
    const newData: DatabaseSchema = {
      supervisores: Array.isArray(imported.supervisores) ? imported.supervisores : this.data.supervisores,
      separadores: Array.isArray(imported.separadores) ? imported.separadores : this.data.separadores,
      caixas_base: Array.isArray(imported.caixas_base) ? imported.caixas_base : this.data.caixas_base,
      lancamentos: Array.isArray(imported.lancamentos) ? imported.lancamentos : this.data.lancamentos,
      tempos_ociosos: Array.isArray(imported.tempos_ociosos) ? imported.tempos_ociosos : (this.data.tempos_ociosos || []),
      produtos: Array.isArray(imported.produtos) ? imported.produtos : (this.data.produtos || []),
      tempos_operacao: Array.isArray(imported.tempos_operacao) ? imported.tempos_operacao : (this.data.tempos_operacao || []),
      config_tempos_operacao: imported.config_tempos_operacao || this.data.config_tempos_operacao || { limiarPausaProlongadaMinutos: 60 },
      reinicios_produtividade: Array.isArray(imported.reinicios_produtividade) ? imported.reinicios_produtividade : (this.data.reinicios_produtividade || []),
      exclusoes_metricas_antigas: Array.isArray(imported.exclusoes_metricas_antigas) ? imported.exclusoes_metricas_antigas : (this.data.exclusoes_metricas_antigas || []),
      corte_metricas_data: imported.corte_metricas_data || this.data.corte_metricas_data || ''
    };

    // Confirma as gravações antes de publicar sucesso e substituir a memória.
    for (const collectionName of ['supervisores', 'separadores', 'caixas_base', 'lancamentos', 'tempos_ociosos'] as const) {
      if (collectionName === 'supervisores' && !Array.isArray(imported.supervisores)) continue;
      const records = newData[collectionName];
      if (records.length > 0) {
        const saved = await batchSaveToFirestore(collectionName, records);
        if (saved !== records.length) throw new Error(`Restauração não confirmada: ${collectionName}.`);
      }
    }
    if (!Array.isArray(imported.supervisores)) newData.supervisores = this.data.supervisores;
    if (Array.isArray(imported.caixas_base) && !await checkpointCaixasRestauradas(newData.caixas_base)) {
      throw new Error('Gravações do backup concluídas, mas a cópia completa no Upstash não foi confirmada. Confira se o backup contém toda a Base Geral e tente novamente.');
    }
    this.data = newData;
    this.cloudCaixasTotal = newData.caixas_base.length;
    this.caixasCloudRevision = null;
    this.caixasFreshness.invalidate();
    this.caixasCacheRevision++;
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

