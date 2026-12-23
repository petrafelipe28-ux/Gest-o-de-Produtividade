import {firebasePrimaryTarget} from './migrationAuthority';
import {resourceBudget} from './resourceBudgetManager';
import {recordDbUsage} from './dbUsage';
import { randomUUID as mutationUUID } from 'node:crypto';
import { loadLancamentosPartitions, saveLancamentosPartitions, type MissingLaunchMonth } from './lancamentosCache';
import { CAIXAS_CHANGES_KEY, InvalidConfirmedCaixas, mergeConfirmedCaixas, persistConfirmedCaixas } from './caixasConfirmedChanges';
import 'dotenv/config';
import Redis from 'ioredis';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.join(process.cwd(), 'data');
let redisClient: Redis | null = null;
let isRedisConnected = false;

/**
 * Inicializa e obtém o cliente oficial do Upstash Redis.
 */
export function getRedisClient(): Redis | null {
  if (redisClient) return redisClient;

  let redisUrl = process.env.REDIS_URL;
  if (!redisUrl && process.env.NODE_ENV !== 'production') {
    try {
      const configPath = path.join(DATA_DIR, 'redis_config.json');
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        if (parsed?.redisUrl) redisUrl = parsed.redisUrl;
      }
    } catch {}
  }

  if (!redisUrl) {
    console.warn('⚠️ [Upstash Redis] REDIS_URL não encontrada.');
    return null;
  }

  try {
    const isUpstash = redisUrl.includes('upstash.io');
    if (isUpstash && redisUrl.startsWith('redis://')) {
      redisUrl = redisUrl.replace('redis://', 'rediss://');
    }

    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      connectTimeout: 8000,
      lazyConnect: true,
      tls: isUpstash || redisUrl.startsWith('rediss://') ? { rejectUnauthorized: true } : undefined,
      retryStrategy(times) {
        if (times > 5) {
          console.warn('⚠️ [Upstash Redis] Falhas repetidas de reconexão.');
          return null;
        }
        return Math.min(times * 1000, 3000);
      }
    });

    resourceBudget.attachRedis(redisClient);

    redisClient.on('connect', () => {
      isRedisConnected = true;
      console.log('⚡ [Upstash Redis Cloud] Conectado com sucesso ao cluster oficial Upstash!');
    });

    redisClient.on('ready', () => {
      isRedisConnected = true;
      void resourceBudget.refreshProvider();
      void redisClient!.eval("for _, key in ipairs(KEYS) do redis.call('PERSIST', key) end return 1", 3, 'metricas:reinicios', 'upstash:reinicios_produtividade', 'upstash:config_tempos_operacao').catch(err => console.warn('Persistência dos controles pendente:', err.message));
      // Legacy alias migration scans the whole keyspace; the primary snapshot already has its RAM index.
      // Leave the migration marker and all keys intact, and resume only outside Redis primary mode.
      if(process.env.REDIS_PRIMARY_TEMPORARY!=='true')void applyLegacyCaixaExpiry(redisClient!).catch((err) =>
        console.warn('⚠️ [Upstash Redis] Prazo das cópias antigas pendente:', err.message));
    });

    redisClient.on('error', (err) => {
      isRedisConnected = false;
      console.warn('⚠️ [Upstash Redis] Erro de conexão:', err.message);
    });

    redisClient.on('close', () => {
      isRedisConnected = false;
    });

    redisClient.connect().catch((err) => {
      isRedisConnected = false;
      console.warn('⚠️ [Upstash Redis] Falha na conexão inicial:', err.message);
    });

    return redisClient;
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao instanciar ioredis:', err?.message);
    redisClient = null;
    isRedisConnected = false;
    return null;
  }
}

// Inicializa a conexão
export const redis = getRedisClient();

export function isRedisAvailable(): boolean {
  return isRedisConnected && redisClient !== null;
}

export function isUpstashCloudActive(): boolean {
  return isRedisConnected;
}

export const DEFAULT_REDIS_TTL = 40 * 60; // 40 minutos (2400 segundos)

/**
 * Busca item exclusivamente no Upstash Redis
 */
export async function redisGet<T = any>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (!client) return null;

  try {
    const raw = await client.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao ler chave "${key}":`, err.message);
    return null;
  }
}

/**
 * Salva item exclusivamente no Upstash Redis
 */
export async function redisSet(key: string, value: any, ttlSeconds: number = DEFAULT_REDIS_TTL): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;

  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (ttlSeconds && ttlSeconds > 0) {
      await client.set(key, serialized, 'EX', ttlSeconds);
    } else {
      await client.set(key, serialized);
    }
    return true;
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao gravar chave "${key}":`, err.message);
    return false;
  }
}

/**
 * Deleta chaves exclusivamente no Upstash Redis
 */
export async function redisDel(...keys: string[]): Promise<boolean> {
  const client = getRedisClient();
  if (!client || keys.length === 0) return false;

  try {
    await client.del(...keys);
    return true;
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao deletar chaves:`, err.message);
    return false;
  }
}

/**
 * Salva o estado completo da base de dados no Upstash Redis de forma PERMANENTE (Sem expiração/TTL)
 */
export async function saveDatabaseStateToUpstash(state: {
  caixas_base: any[];
  supervisores: any[];
  separadores: any[];
  lancamentos: any[];
  tempos_ociosos: any[];
  tempos_operacao?: any[];
  config_tempos_operacao?: any;
  reinicios_produtividade?: any[];
  corte_metricas_data?: string;
  exclusoes_metricas_antigas?: any[];
}, verifiedDurableBase=false): Promise<boolean> {
  if(firebasePrimaryTarget())return true;
  const client = getRedisClient();
  if (!client) return false;

  try {
    console.log(`⚡ [Upstash Redis] Salvando estado permanente na nuvem (${state.caixas_base.length} caixas, ${state.separadores.length} separadores)...`);
    
    // Proteção: apenas sobrescreve upstash:caixas_base se houver registros válidos
    if(verifiedDurableBase){recordDbUsage('Upstash / cópia legada da base',{skipped:1});}
    else if (Array.isArray(state.caixas_base) && state.caixas_base.length > 0) {
      // Compare and rotate on the server: no multi-megabyte GET/backup round trip.
      // One fixed backup, unchanged snapshots do not replace the previous version.
      await client.eval(SAVE_BASE_IF_CHANGED, 2,
        'upstash:caixas_base', 'upstash:caixas_base:backup_latest',
        JSON.stringify(state.caixas_base));
    } else {
      console.log('⚡ [Upstash Redis] state.caixas_base vazio em memória: preservando base existente no Upstash.');
    }

    // Cadastros e controles permanecem duráveis; lançamentos usam cache mensal
    if (Array.isArray(state.supervisores) && state.supervisores.length > 0) {
      await client.set('upstash:supervisores', JSON.stringify(state.supervisores));
    }
    if (Array.isArray(state.separadores) && state.separadores.length > 0) {
      await client.set('upstash:separadores', JSON.stringify(state.separadores));
    }
    if (Array.isArray(state.lancamentos)) {
      await saveLancamentosPartitions(client, state.lancamentos);
    }
    if (Array.isArray(state.tempos_ociosos)) {
      await client.set('upstash:tempos_ociosos', JSON.stringify(state.tempos_ociosos));
    }
    if (Array.isArray(state.tempos_operacao)) {
      await client.set('upstash:tempos_operacao', JSON.stringify(state.tempos_operacao));
    }
    if (Array.isArray(state.reinicios_produtividade)) {
      await client.set('upstash:reinicios_produtividade', JSON.stringify(state.reinicios_produtividade));
    }
    if (state.config_tempos_operacao) {
      await client.set('upstash:config_tempos_operacao', JSON.stringify(state.config_tempos_operacao));
    }
    await client.set('upstash:metricas_controle', JSON.stringify({ corte_metricas_data: state.corte_metricas_data || '', exclusoes_metricas_antigas: state.exclusoes_metricas_antigas || [] }));
    await client.set('upstash:last_sync', new Date().toISOString());
    console.log('✅ [Upstash Redis] Estado salvo: cadastros e partições operacionais permanentes.');
    return true;
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao sincronizar estado com Upstash:', err.message);
    return false;
  }
}

/**
 * Salva apenas os separadores no Upstash sem expiração
 */
export async function saveSeparadoresToUpstash(separadores: any[]): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:separadores', JSON.stringify(separadores));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar separadores:', err.message);
  }
}

/**
 * Salva apenas os supervisores no Upstash sem expiração
 */
export async function saveSupervisoresToUpstash(supervisores: any[]): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:supervisores', JSON.stringify(supervisores));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar supervisores:', err.message);
  }
}

/**
 * Salva lançamentos em partições mensais de cache com prazo de 48 horas
 */
export async function saveLancamentosToUpstash(lancamentos: any[], appendOnly=false): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) return;
  try {
    await saveLancamentosPartitions(client, lancamentos,appendOnly);
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar lançamentos:', err.message);
  }
}

/**
 * Salva apenas os tempos ociosos no Upstash sem expiração
 */
export async function saveTemposOciososToUpstash(tempos: any[]): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:tempos_ociosos', JSON.stringify(tempos));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar tempos ociosos:', err.message);
  }
}

/**
 * Registra o timestamp da última confirmação/bipe de lote de um operador individual no Redis
 */
export async function setOperadorUltimoBip(operadorId: string, timestamp: number, loteId?: string): Promise<void> {  const client = getRedisClient();
  if (!client || !operadorId) return;
  try {
    const payload = JSON.stringify({ timestamp, loteId: loteId || '' });
    // Mantém por 24 horas (86400s) para rastreamento de turno
    await client.set(`operador:last_bip:${operadorId}`, payload, 'EX', 86400);
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao registrar último bipe do operador ${operadorId}:`, err.message);
  }
}

/**
 * Recupera o timestamp da confirmação anterior do operador no Redis
 */
export async function getOperadorUltimoBip(operadorId: string): Promise<{ timestamp: number; loteId?: string } | null> {
  const client = getRedisClient();
  if (!client || !operadorId) return null;
  try {
    const raw = await client.get(`operador:last_bip:${operadorId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao ler último bipe do operador ${operadorId}:`, err.message);
    return null;
  }
}

export interface EstadoAtividadeRedis {
  operadorId: string;
  nomeOperador: string;
  status: 'ativo' | 'encerrado';
  encerradoEm?: string | null;
  encerradoPor?: string | null;
  ultimoBipeTimestamp?: string | null;
  ociosidadeAdicionalConsolidadaMinutos: number;
  observacao?: string;
  updatedAt: string;
}

/**
 * Salva o estado de atividade do operador (ativo ou encerrado com ociosidade consolidada) no Redis
 */
export async function setOperadorEstadoAtividade(estado: EstadoAtividadeRedis): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client || !estado.operadorId) return;
  try {
    const payload = JSON.stringify(estado);
    // Persiste por 48 horas (172800s) para garantir preservação mesmo se o servidor reiniciar
    await client.set(`operador:estado_atividade:${estado.operadorId}`, payload, 'EX', 172800);
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao registrar estado de atividade do operador ${estado.operadorId}:`, err.message);
  }
}

/**
 * Recupera o estado de atividade do operador no Redis
 */
export async function getOperadorEstadoAtividade(operadorId: string): Promise<EstadoAtividadeRedis | null> {
  const client = getRedisClient();
  if (!client || !operadorId) return null;
  try {
    const raw = await client.get(`operador:estado_atividade:${operadorId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao ler estado de atividade do operador ${operadorId}:`, err.message);
    return null;
  }
}

/**
 * Salva o histórico de tempos de operação (intervalos entre lotes) no Upstash
 */
/** A exclusão exige confirmação do cache, sem engolir erro de persistência. */
export async function confirmarExclusaoMetricasUpstash(tempos: any[], reinicios: any[], controle: any): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) throw new Error('Upstash indisponível. Exclusão ainda não confirmada no cache.');
  await client.set('upstash:tempos_operacao', JSON.stringify(tempos));
  await client.set('upstash:reinicios_produtividade', JSON.stringify(reinicios));
  await client.set('metricas:reinicios', JSON.stringify(reinicios));
  await client.set('upstash:metricas_controle', JSON.stringify(controle));
}

export async function saveTemposOperacaoToUpstash(tempos: any[]): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) return;
  try {
    const payload=JSON.stringify(tempos);
    const changed=await client.eval("local old=redis.call('GET',KEYS[1]); if old==ARGV[1] then if redis.call('TTL',KEYS[1])>=0 then redis.call('PERSIST',KEYS[1]); return 1 end return 0 end redis.call('SET',KEYS[1],ARGV[1]); return 1",1,'upstash:tempos_operacao',payload);
    recordDbUsage('Upstash / tempos de operação',{writes:Number(changed),skipped:1-Number(changed),bytes:Buffer.byteLength(payload)});
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar tempos de operação:', err.message);
  }
}

/**
 * Salva a configuração de limiar de pausa prolongada no Upstash
 */
export async function saveConfigTemposOperacaoToUpstash(config: any): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:config_tempos_operacao', JSON.stringify(config));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar config de tempos de operação:', err.message);
  }
}

/**
 * Carrega o estado da base de dados salvo no Upstash Redis
 */
async function loadReiniciosSnapshot(client: any, cacheOnly = false): Promise<string> {
  const cached = await client.get('upstash:reinicios_produtividade');
  if (cached !== null) { await client.persist('upstash:reinicios_produtividade'); return cached; }
  if (cacheOnly) throw new Error('Cache de zeragens ausente.');
  const { recuperarReiniciosFirestore } = await import('./firebase');
  const rows = await recuperarReiniciosFirestore();
  const payload = JSON.stringify(rows);
  // Do not overwrite a newer reset written while recovery was in progress.
  const stored = await client.set('upstash:reinicios_produtividade', payload, 'NX');
  if (stored) return payload;
  const newer = await client.get('upstash:reinicios_produtividade');
  if (newer === null) throw new Error('Cache de zeragens mudou durante a recuperação.');
  return newer;
}

export async function loadDatabaseStateFromUpstash(cacheOnly = false, verifiedRevision?: string): Promise<{
  caixas_base?: any[];
  caixasRecoveryRequired?: boolean;
  caixasVerifiedRevision?: string;
  supervisores?: any[];
  separadores?: any[];
  lancamentos?: any[];
  tempos_ociosos?: any[];
  tempos_operacao?: any[];
  config_tempos_operacao?: any;
  reinicios_produtividade?: any[];
  corte_metricas_data?: string;
  exclusoes_metricas_antigas?: any[];
  last_sync?: string;
  lancamentosDirtyToken?: string;
  missingLaunchMonths?: MissingLaunchMonth[];
  lancamentosRecoveryError?: string;
  reiniciosRecoveryError?: string;
} | null> {
  const client = getRedisClient();
  if (!client) return null;

  try {
    const lancamentosDirtyToken = await client.get('upstash:lancamentos:dirty:v1');


    const missingLaunchMonths: MissingLaunchMonth[] = [];
    let lancamentosRecoveryError: string | undefined;
    let reiniciosRecoveryError: string | undefined;
    const [rawSups, rawSeps, rawLancs, rawTempos, rawOperacao, rawConfig, rawReinicios, rawSync, rawControle] = await Promise.all([
      client.get('upstash:supervisores'),
      client.get('upstash:separadores'),
      loadLancamentosPartitions(client, async month => {
        if (cacheOnly) throw new Error('Partição ausente; recuperação Firebase necessária.');
        const { recuperarLancamentosFirestore } = await import('./firebase');
        return recuperarLancamentosFirestore(month);
      }, Boolean(lancamentosDirtyToken), async () => {
        const {loadContingencia} = await import('./lancamentosContingencia');
        const receipts = await loadContingencia();
        return [...new Map(receipts.flatMap(r=>r.rows).map(r=>[r.id,r])).values()];
      }, cacheOnly && process.env.REDIS_PRIMARY_TEMPORARY==='true' ? missingLaunchMonths : undefined).catch((error: any) => { lancamentosRecoveryError = error?.message || 'Falha na recuperação mensal'; return undefined; }),
      client.get('upstash:tempos_ociosos'),
      client.get('upstash:tempos_operacao'),
      client.get('upstash:config_tempos_operacao'),
      loadReiniciosSnapshot(client, cacheOnly).catch((error: any) => { reiniciosRecoveryError = error?.message || 'Falha ao recuperar zeragens'; return null; }),
      client.get('upstash:last_sync'),
      client.get('upstash:metricas_controle')
    ]);

    const controle = rawControle ? JSON.parse(rawControle) : {};
    let caixas: any[] | undefined;
    let caixasRecoveryRequired = false;
    let caixasVerifiedRevision: string | undefined;
    const durable=verifiedRevision?await loadDurableCaixasFromUpstash():null;
    if(durable&&durable.complete!==false&&durable.items.length>=10000&&durable.revision===verifiedRevision){
      caixas=durable.items;caixasVerifiedRevision=durable.revision;
      recordDbUsage('Upstash / recuperação da base durável',{skipped:1});
      console.info('[Upstash Redis] Snapshot durável recuperado:',JSON.stringify({caixas:caixas.length,validado:true}));
    }else try {
      const [rawCaixas, rawChanges] = await Promise.all([
        client.get('upstash:caixas_base'), client.hgetall(CAIXAS_CHANGES_KEY),
      ]);
      caixas = mergeConfirmedCaixas(rawCaixas ? JSON.parse(rawCaixas) : [], rawChanges);
    } catch (error) {
      caixasRecoveryRequired = true;
      console.warn('[Upstash Redis] Cópia legada rejeitada; verificando snapshot durável sem alterar o diário.',
        error instanceof InvalidConfirmedCaixas ? error.counts : { caixasCacheUnreadable: true });
      const snapshot = durable || await loadDurableCaixasFromUpstash();
      // A complete versioned snapshot supersedes a corrupt legacy overlay only
      // when its revision was just verified against the authenticated Firestore.
      // During explicit quota contingency the same complete snapshot is usable
      // as an unverified copy; never interpret missing legacy items as deletions.
      if (snapshot && snapshot.complete !== false && snapshot.items.length >= 10000 &&
          (cacheOnly || (verifiedRevision && snapshot.revision === verifiedRevision))) {
        caixas = snapshot.items;
        caixasRecoveryRequired = false;
        caixasVerifiedRevision = !cacheOnly ? snapshot.revision : undefined;
        console.info('[Upstash Redis] Snapshot durável recuperado:',JSON.stringify({caixas:caixas.length,validado:!!caixasVerifiedRevision}));
      }
    }
    const supervisores = rawSups ? JSON.parse(rawSups) : [];
    const separadores = rawSeps ? JSON.parse(rawSeps) : [];
    const lancamentos = rawLancs;
    const tempos_ociosos = rawTempos ? JSON.parse(rawTempos) : [];
    const tempos_operacao = !lancamentosDirtyToken && rawOperacao ? JSON.parse(rawOperacao) : [];
    const config_tempos_operacao = rawConfig ? JSON.parse(rawConfig) : null;
    const reinicios_produtividade = rawReinicios ? JSON.parse(rawReinicios) : undefined;

    console.log(`⚡ [Upstash Redis] Estado recuperado da nuvem: ${caixas?.length ?? 'indisponíveis'} caixas, ${separadores.length} separadores, ${supervisores.length} supervisores, ${tempos_operacao.length} tempos de operação, ${reinicios_produtividade?.length ?? 0} reinícios.`);
    return {
      caixas_base: caixas,
      caixasRecoveryRequired,
      caixasVerifiedRevision,
      supervisores,
      separadores,
      lancamentos,
      lancamentosDirtyToken: lancamentosDirtyToken || undefined,
      missingLaunchMonths,
      lancamentosRecoveryError,
      reiniciosRecoveryError,
      tempos_ociosos,
      tempos_operacao,
      config_tempos_operacao,
      reinicios_produtividade,
      corte_metricas_data: controle.corte_metricas_data || '',
      exclusoes_metricas_antigas: controle.exclusoes_metricas_antigas || [],
      last_sync: rawSync || undefined
    };
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao recuperar estado do Upstash:', err.message);
    return null;
  }
}

/**
 * Atualiza uma caixa individualmente no Upstash Redis de forma permanente
 */
// Keep compatibility with existing code/ID aliases without writing identical keys twice.
const INDEX_BATCH_COMMANDS = 100;
const CAIXA_INDEX_TTL_SECONDS = 48 * 60 * 60;
const INDEX_BATCH_BYTES = 256 * 1024;
async function writeCaixaIndexes(client: Redis, items: any[]): Promise<void> {
  let pipeline = client.pipeline();
  let count = 0;
  let bytes = 0;
  const flush = async () => {
    if (!count) return;
    const results = await pipeline.exec();
    if (!results || results.length !== count) throw new Error('Lote de índices não confirmado.');
    for (const [error] of results) if (error) throw error;
    pipeline = client.pipeline();
    count = 0;
    bytes = 0;
  };
  for (const item of items) {
    if (!item) continue;
    const id = item.id || item._id;
    const code = item.caixa || item.codigo;
    const keys = new Set<string>();
    if (id) keys.add(`caixa:${id}`);
    if (code) {
      keys.add(`caixa:code:${code}`);
      keys.add(`caixa:code:${String(code).trim().toUpperCase()}`);
    }
    const value = JSON.stringify(item);
    for (const key of keys) {
      const size = Buffer.byteLength(key) + Buffer.byteLength(value);
      if (count && (count >= INDEX_BATCH_COMMANDS || bytes + size > INDEX_BATCH_BYTES)) await flush();
      pipeline.set(key, value, 'EX', CAIXA_INDEX_TTL_SECONDS);
      count++;
      bytes += size;
    }
  }
  await flush();
}

// One-time incremental migration of disposable aliases only. No Firebase reads.
const CAIXA_EXPIRY_MIGRATION = 'upstash:migrations:caixa_indexes_ttl_48h:v1';
let caixaExpiryMigrationRunning = false;
const EXPIRE_LEGACY_CAIXAS = `
local changed = 0
for _, key in ipairs(KEYS) do
  if string.sub(key, 1, 6) == 'caixa:' and redis.call('TTL', key) == -1 then
    changed = changed + redis.call('EXPIRE', key, ARGV[1])
  end
end
return changed
`;
async function applyLegacyCaixaExpiry(client: Redis): Promise<void> {
  if (caixaExpiryMigrationRunning) return;
  caixaExpiryMigrationRunning = true;
  try {
    if (await client.get(CAIXA_EXPIRY_MIGRATION)) return;
    // Do not expire old aliases if the permanent bootstrap list is absent/empty.
    if (await client.strlen('upstash:caixas_base') <= 2) return;
    let cursor = '0';
    do {
      const [next, found] = await client.scan(cursor, 'MATCH', 'caixa:*', 'COUNT', 100);
      cursor = next;
      const keys = found.filter(key => key.startsWith('caixa:'));
      for (let i = 0; i < keys.length; i += 100) {
        const batch = keys.slice(i, i + 100);
        await client.eval(EXPIRE_LEGACY_CAIXAS, batch.length, ...batch, CAIXA_INDEX_TTL_SECONDS);
      }
      // Pace the one-time maintenance; normal requests continue while it runs.
      if (cursor !== '0') await new Promise(resolve => setTimeout(resolve, 50));
    } while (cursor !== '0');
    await client.set(CAIXA_EXPIRY_MIGRATION, new Date().toISOString());
  } finally {
    caixaExpiryMigrationRunning = false;
  }
}

const SAVE_BASE_IF_CHANGED = `
local previous = redis.call('GET', KEYS[1])
if previous == ARGV[1] then
  redis.call('PERSIST', KEYS[1])
  return 0
end
if previous and string.len(previous) > 10 and previous ~= '[]' then
  redis.call('SET', KEYS[2], previous)
end
redis.call('SET', KEYS[1], ARGV[1])
return 1
`;

export async function updateRedisCaixa(caixaItem: any): Promise<void> {
  if (!caixaItem) return;
  const client = getRedisClient();
  if (!client) return;

  try {
    await writeCaixaIndexes(client, [caixaItem]);
    // Derived page only; rebuilding it avoids a read/modify/write race and extra traffic.
    await client.del('caixas:lista');
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Falha ao atualizar caixa:', err.message);
  }
}

/**
 * Consulta uma caixa diretamente no cache do Upstash Redis por código ou ID
 */
export async function lookupRedisCaixa(codeOrId: string): Promise<any | null> {
  if (!codeOrId) return null;
  const client = getRedisClient();
  if (!client) return null;

  try {
    const clean = String(codeOrId).trim().toUpperCase();
    const raw = await client.get(`caixa:code:${clean}`) || 
                await client.get(`caixa:${codeOrId}`) || 
                await client.get(`caixa:cx_${clean}`);
    if (raw) {
      return JSON.parse(raw);
    }
    return null;
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao consultar caixa ${codeOrId}:`, err.message);
    return null;
  }
}

/**
 * Atualização em lote dos índices temporários de caixas (48 horas)
 */
export async function updateRedisCaixasLote(caixasItems: any[]): Promise<void> {
  if (!Array.isArray(caixasItems) || caixasItems.length === 0) return;
  const client = getRedisClient();
  if (!client) return;

  try {
    await writeCaixaIndexes(client, caixasItems);
    await client.del('caixas:lista');
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Falha no lote:', err.message);
  }
}

/**
 * Remoção de caixa no Upstash Redis
 */
export async function removeRedisCaixa(id: string, code: string): Promise<void> {
  if (!id || !code) return;
  const client = getRedisClient();
  if (!client) return;

  try {
    const keys = new Set([`caixa:${id}`, `caixa:code:${code}`, `caixa:code:${code.trim().toUpperCase()}`, 'caixas:lista']);
    await client.del(...keys);
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Falha ao remover caixa:', err.message);
  }
}

/**
 * Invalida o cache de caixas no Upstash Redis
 */
export async function invalidateRedisCaixas(motivo?: string): Promise<void> {
  const client = getRedisClient();
  if (!client) return;

  try {
    await client.del('caixas:lista');
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', 'caixas:lista_base_*', 'COUNT', 100);
      cursor = next;
      // SCAN COUNT is a hint, so also bound the deletion batches.
      for (let i = 0; i < keys.length; i += 100) {
        await client.del(...keys.slice(i, i + 100));
      }
    } while (cursor !== '0');
    console.log(`🧹 [Upstash Redis] Páginas de caixas invalidadas (${motivo || 'Operação realizada'}).`);
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao invalidar caixas:', err.message);
  }
}

/**
 * Invalida todas as chaves no Upstash Redis
 */
export async function invalidateAllRedis(motivo?: string): Promise<void> {
  const client = getRedisClient();
  if (!client) return;

  try {
    await client.del('caixas:lista');
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao limpar chaves:', err.message);
  }
}

/**
 * Limpa o cache do último bipe registrado para um operador no Upstash Redis
 */
export async function clearOperadorUltimoBip(operadorId: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !operadorId) return;
  try {
    await client.del(`operador:last_bip:${operadorId}`);
  } catch (err: any) {
    console.warn(`⚠️ [Upstash Redis] Erro ao limpar último bipe do operador ${operadorId}:`, err.message);
  }
}

/**
 * Salva a lista de reinícios de indicadores no Upstash Redis para cache rápido
 */
export async function saveReiniciosToUpstash(reinicios: any[]): Promise<void> {
  if(firebasePrimaryTarget())return;
  const client = getRedisClient();
  if (!client || !Array.isArray(reinicios)) return;
  try {
    await client.set('metricas:reinicios', JSON.stringify(reinicios));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar reinicios em cache:', err.message);
  }
}

/**
 * Carrega a lista de reinícios de indicadores do Upstash Redis
 */
export async function loadReiniciosFromUpstash(): Promise<any[] | null> {
  const client = getRedisClient();
  if (!client) return null;
  try {
    const raw = await client.get('metricas:reinicios');
    if (raw) return JSON.parse(raw);
    const durable = await loadReiniciosSnapshot(client);
    if (!durable) return null;
    await client.set('metricas:reinicios', durable);
    return JSON.parse(durable);
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao carregar reinicios do cache:', err.message);
    return null;
  }
}
export interface ExclusaoIntervalo {
  operadorId: string;
  intervaloId: string;
  excluidoEm: string;
  administradorId: string;
}

export async function carregarExclusoesIntervalos(): Promise<
  ExclusaoIntervalo[]
> {
  if(firebasePrimaryTarget())return import('./firebase').then(m=>m.carregarIntervalosExcluidosMigrados());
  const client = getRedisClient();

  if (!client) {
    throw new Error('Redis indisponível para consultar exclusões.');
  }

  const registros = await client.hgetall(
    'cd:produtividade:intervalos-excluidos:v1'
  );

  return Object.values(registros).map(raw => {
    const registro = JSON.parse(raw);

    if (
      typeof registro.operadorId !== 'string' ||
      typeof registro.intervaloId !== 'string' ||
      typeof registro.administradorId !== 'string' ||
      !Number.isFinite(Date.parse(registro.excluidoEm))
    ) {
      throw new Error('Registro de exclusão de intervalo inválido.');
    }

    return registro as ExclusaoIntervalo;
  });
}

export async function salvarExclusoesIntervalos(
  registros: ExclusaoIntervalo[]
): Promise<void> {
  if(firebasePrimaryTarget()){await import('./firebase').then(m=>m.salvarIntervalosExcluidosMigrados(registros));return;}
  if (registros.length === 0) return;

  const client = getRedisClient();

  if (!client) {
    throw new Error('Redis indisponível. Nenhum intervalo foi excluído.');
  }

  const campos: Record<string, string> = {};

  for (const registro of registros) {
    const chave = JSON.stringify([
      registro.operadorId,
      registro.intervaloId
    ]);

    campos[chave] = JSON.stringify(registro);
  }

  await client.hset(
    'cd:produtividade:intervalos-excluidos:v1',
    campos
  );
}

// Base permanente no Upstash, isolada dos caches de 40 minutos.
export async function loadDurableCaixasFromUpstash() {
  const client = getRedisClient();
  if (!client) return null;
  try {
    const { readCaixasSnapshot } = await import('./caixasUpstashCache');
    return await readCaixasSnapshot(client);
  } catch (error) { console.warn('Base durável Upstash indisponível:', error); return null; }
}

export async function saveDurableCaixasToUpstash(snapshot: import('./caixasUpstashCache').CaixasSnapshot, expectedRevision: string | null): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;
  try {
    const { publishCaixasSnapshot } = await import('./caixasUpstashCache');
    return await publishCaixasSnapshot(client, snapshot, expectedRevision);
  } catch (error) { console.warn('Falha ao reconstruir base durável Upstash:', error); return false; }
}

export async function patchDurableCaixasInUpstash(before: string, after: string, items: any[], deletedIds: string[]): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;
  try {
    const { patchCaixasSnapshot } = await import('./caixasUpstashCache');
    return await patchCaixasSnapshot(client, before, after, items, deletedIds);
  } catch (error) { console.warn('Patch Upstash não confirmado; próxima recarga validará a versão no Firebase:', error); return false; }
}


/** Consulta leve: só a versão, sem transferir novamente milhares de caixas. */
// Atomic metadata check: detects missing/extra hash entries without downloading 38k JSON documents.
export async function getDurableCaixasMetadata(): Promise<{revision:string;count:number}|null>{
  const client=getRedisClient();if(!client)return null;
  try{
    const {CAIXAS_DURABLE_KEY}=await import('./caixasUpstashCache');
    const result=await client.eval("local r=redis.call('HGET',KEYS[1],'__revision'); local c=redis.call('HGET',KEYS[1],'__count'); if not r or not c or tonumber(c) ~= redis.call('HLEN',KEYS[1])-2 then return {} end return {r,c}",1,CAIXAS_DURABLE_KEY) as string[];
    if(!Array.isArray(result)||result.length!==2||!/^\d+$/.test(result[1]))return null;
    return {revision:result[0],count:Number(result[1])};
  }catch{return null;}
}

export async function getDurableCaixasRevision(): Promise<string | null> {
  const client = getRedisClient();
  if (!client) return null;
  try {
    const { CAIXAS_DURABLE_KEY } = await import('./caixasUpstashCache');
    return await client.hget(CAIXAS_DURABLE_KEY, '__revision');
  } catch { return null; }
}

export async function confirmarAlteracoesCaixasUpstash(items: any[], deleted: any[] = []): Promise<void> {
  if(firebasePrimaryTarget())return;
  await persistConfirmedCaixas(getRedisClient(), items, deleted);
}
export async function marcarMutacaoLancamentos(): Promise<string> {
  const client = getRedisClient();
  if (!client) throw Object.assign(new Error('Cache indisponível para proteger esta alteração. Tente novamente.'), {status:503});
  const token = mutationUUID();
  const result = await client.set('upstash:lancamentos:dirty:v1', token, 'NX');
  if (result !== 'OK') throw Object.assign(new Error('Recuperação de alterações pendente. Recarregue o histórico antes de editar ou excluir.'), {status:503});
  return token;
}
export async function publicarMutacaoLancamentos(rows: any[], token: string, tempos: any[]): Promise<void> {
  const client = getRedisClient();
  if (!client) throw new Error('Redis indisponível após gravação canônica.');
  await saveLancamentosPartitions(client, rows);
  await client.set("upstash:tempos_operacao", JSON.stringify(tempos));
  await client.eval("if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0", 1, 'upstash:lancamentos:dirty:v1', token);
}


/**
 * Explicit read-only migration audit entry point. Never called by normal
 * startup and never changes Redis/Firestore authority.
 */
export async function auditHistoricalContingencyJournal(){
 const client=getRedisClient();
 if(!client)throw Object.assign(Error('Upstash indisponível para auditoria.'),{statusCode:503});
 const {scanRedisJournalReceipts}=await import('./hybridRedisJournalAudit');
 return scanRedisJournalReceipts({
  hget:(key,field)=>client.hget(key,field),
  hlen:key=>client.hlen(key),
  hscan:(key,cursor,match,pattern,count,size)=>client.hscan(key,cursor,match,pattern,count,size)
 });
}
