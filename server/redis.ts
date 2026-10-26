import { CAIXAS_CHANGES_KEY, mergeConfirmedCaixas, persistConfirmedCaixas } from './caixasConfirmedChanges';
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
  if (!redisUrl) {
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

    redisClient.on('connect', () => {
      isRedisConnected = true;
      console.log('⚡ [Upstash Redis Cloud] Conectado com sucesso ao cluster oficial Upstash!');
    });

    redisClient.on('ready', () => {
      isRedisConnected = true;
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
}): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;

  try {
    console.log(`⚡ [Upstash Redis] Salvando estado permanente na nuvem (${state.caixas_base.length} caixas, ${state.separadores.length} separadores)...`);
    
    // Proteção: apenas sobrescreve upstash:caixas_base se houver registros válidos
    if (Array.isArray(state.caixas_base) && state.caixas_base.length > 0) {
      try {
        const existing = await client.get('upstash:caixas_base');
        if (existing && existing.length > 10 && existing !== '[]') {
          await client.set('upstash:caixas_base:backup_latest', existing);
        }
      } catch {}
      // Persistência PERMANENTE sem TTL (não expira após 40 minutos)
      await client.set('upstash:caixas_base', JSON.stringify(state.caixas_base));
    } else {
      console.log('⚡ [Upstash Redis] state.caixas_base vazio em memória: preservando base existente no Upstash.');
    }

    // Demais coleções oficiais persistidas SEM TTL
    if (Array.isArray(state.supervisores) && state.supervisores.length > 0) {
      await client.set('upstash:supervisores', JSON.stringify(state.supervisores));
    }
    if (Array.isArray(state.separadores) && state.separadores.length > 0) {
      await client.set('upstash:separadores', JSON.stringify(state.separadores));
    }
    if (Array.isArray(state.lancamentos)) {
      await client.set('upstash:lancamentos', JSON.stringify(state.lancamentos));
    }
    if (Array.isArray(state.tempos_ociosos)) {
      await client.set('upstash:tempos_ociosos', JSON.stringify(state.tempos_ociosos));
    }
    if (Array.isArray(state.tempos_operacao)) {
      await client.set('upstash:tempos_operacao', JSON.stringify(state.tempos_operacao.slice(0, 1000)));
    }
    if (Array.isArray(state.reinicios_produtividade)) {
      await client.set('upstash:reinicios_produtividade', JSON.stringify(state.reinicios_produtividade));
    }
    if (state.config_tempos_operacao) {
      await client.set('upstash:config_tempos_operacao', JSON.stringify(state.config_tempos_operacao));
    }
    await client.set('upstash:metricas_controle', JSON.stringify({ corte_metricas_data: state.corte_metricas_data || '', exclusoes_metricas_antigas: state.exclusoes_metricas_antigas || [] }));
    await client.set('upstash:last_sync', new Date().toISOString());
    console.log('✅ [Upstash Redis] Estado salvo com sucesso de forma PERMANENTE no cluster Upstash!');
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
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:supervisores', JSON.stringify(supervisores));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar supervisores:', err.message);
  }
}

/**
 * Salva apenas os lançamentos no Upstash sem expiração
 */
export async function saveLancamentosToUpstash(lancamentos: any[]): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:lancamentos', JSON.stringify(lancamentos));
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar lançamentos:', err.message);
  }
}

/**
 * Salva apenas os tempos ociosos no Upstash sem expiração
 */
export async function saveTemposOciososToUpstash(tempos: any[]): Promise<void> {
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
  const client = getRedisClient();
  if (!client) throw new Error('Upstash indisponível. Exclusão ainda não confirmada no cache.');
  await client.set('upstash:tempos_operacao', JSON.stringify(tempos));
  await client.set('upstash:reinicios_produtividade', JSON.stringify(reinicios));
  await client.set('metricas:reinicios', JSON.stringify(reinicios));
  await client.set('upstash:metricas_controle', JSON.stringify(controle));
}

export async function saveTemposOperacaoToUpstash(tempos: any[]): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:tempos_operacao', JSON.stringify(tempos), 'EX', DEFAULT_REDIS_TTL);
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar tempos de operação:', err.message);
  }
}

/**
 * Salva a configuração de limiar de pausa prolongada no Upstash
 */
export async function saveConfigTemposOperacaoToUpstash(config: any): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set('upstash:config_tempos_operacao', JSON.stringify(config), 'EX', DEFAULT_REDIS_TTL);
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Erro ao salvar config de tempos de operação:', err.message);
  }
}

/**
 * Carrega o estado da base de dados salvo no Upstash Redis
 */
export async function loadDatabaseStateFromUpstash(): Promise<{
  caixas_base?: any[];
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
} | null> {
  const client = getRedisClient();
  if (!client) return null;

  try {
    const rawCaixas = await client.get('upstash:caixas_base');


    const [rawSups, rawSeps, rawLancs, rawTempos, rawOperacao, rawConfig, rawReinicios, rawSync, rawControle] = await Promise.all([
      client.get('upstash:supervisores'),
      client.get('upstash:separadores'),
      client.get('upstash:lancamentos'),
      client.get('upstash:tempos_ociosos'),
      client.get('upstash:tempos_operacao'),
      client.get('upstash:config_tempos_operacao'),
      client.get('upstash:reinicios_produtividade'),
      client.get('upstash:last_sync'),
      client.get('upstash:metricas_controle')
    ]);

    const controle = rawControle ? JSON.parse(rawControle) : {};
    const rawChanges = await client.hvals(CAIXAS_CHANGES_KEY);
    const caixas = mergeConfirmedCaixas(rawCaixas ? JSON.parse(rawCaixas) : [], rawChanges);
    const supervisores = rawSups ? JSON.parse(rawSups) : [];
    const separadores = rawSeps ? JSON.parse(rawSeps) : [];
    const lancamentos = rawLancs ? JSON.parse(rawLancs) : [];
    const tempos_ociosos = rawTempos ? JSON.parse(rawTempos) : [];
    const tempos_operacao = rawOperacao ? JSON.parse(rawOperacao) : [];
    const config_tempos_operacao = rawConfig ? JSON.parse(rawConfig) : null;
    const reinicios_produtividade = rawReinicios ? JSON.parse(rawReinicios) : [];

    console.log(`⚡ [Upstash Redis] Estado recuperado da nuvem: ${caixas.length} caixas, ${separadores.length} separadores, ${supervisores.length} supervisores, ${tempos_operacao.length} tempos de operação, ${reinicios_produtividade.length} reinícios.`);
    return {
      caixas_base: caixas,
      supervisores,
      separadores,
      lancamentos,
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
export async function updateRedisCaixa(caixaItem: any): Promise<void> {
  if (!caixaItem) return;
  const client = getRedisClient();
  if (!client) return;

  try {
    const itemId = caixaItem.id || caixaItem._id;
    const itemCode = caixaItem.caixa || caixaItem.codigo;

    // Persiste permanentemente sem expiração (NO TTL)
    if (itemId) await client.set(`caixa:${itemId}`, JSON.stringify(caixaItem));
    if (itemCode) {
      await client.set(`caixa:code:${itemCode}`, JSON.stringify(caixaItem));
      await client.set(`caixa:code:${String(itemCode).trim().toUpperCase()}`, JSON.stringify(caixaItem));
    }

    const cachedLista = await redisGet<any>('caixas:lista');
    if (cachedLista && Array.isArray(cachedLista.caixas)) {
      const idx = cachedLista.caixas.findIndex(
        (c: any) => (itemId && c.id === itemId) || (itemCode && (c.caixa === itemCode || c.codigo === itemCode))
      );
      if (idx >= 0) {
        cachedLista.caixas[idx] = { ...cachedLista.caixas[idx], ...caixaItem, updatedAt: new Date().toISOString() };
      } else {
        cachedLista.caixas.unshift({ ...caixaItem, updatedAt: new Date().toISOString() });
        if (cachedLista.caixas.length > 100) cachedLista.caixas.pop();
      }
      await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
    }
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
 * Atualização em lote no Upstash Redis de forma permanente
 */
export async function updateRedisCaixasLote(caixasItems: any[]): Promise<void> {
  if (!Array.isArray(caixasItems) || caixasItems.length === 0) return;
  const client = getRedisClient();
  if (!client) return;

  try {
    const pipeline = client.pipeline();
    for (const item of caixasItems) {
      const id = item.id || item._id;
      const code = item.caixa || item.codigo;
      if (id) pipeline.set(`caixa:${id}`, JSON.stringify(item));
      if (code) {
        pipeline.set(`caixa:code:${code}`, JSON.stringify(item));
        pipeline.set(`caixa:code:${String(code).trim().toUpperCase()}`, JSON.stringify(item));
      }
    }
    await pipeline.exec();
    await redisDel('caixas:lista');
  } catch (err: any) {
    console.warn('⚠️ [Upstash Redis] Falha no lote:', err.message);
  }
}

/**
 * Remoção de caixa no Upstash Redis
 */
export async function removeRedisCaixa(caixaIdOrCode: string): Promise<void> {
  if (!caixaIdOrCode) return;
  const client = getRedisClient();
  if (!client) return;

  try {
    await client.del(`caixa:${caixaIdOrCode}`, `caixa:code:${caixaIdOrCode}`, 'caixas:lista');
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
    const keysToDelete: string[] = ['caixas:lista'];

    try {
      const paginatedKeys = await client.keys('caixas:lista_base_*');
      if (Array.isArray(paginatedKeys) && paginatedKeys.length > 0) {
        keysToDelete.push(...paginatedKeys);
      }
    } catch {
      // Fallback com scanStream se keys estiver desabilitado
      try {
        const stream = client.scanStream({ match: 'caixas:lista_base_*', count: 100 });
        await new Promise<void>((resolve) => {
          stream.on('data', (found: string[]) => {
            if (found && found.length) keysToDelete.push(...found);
          });
          stream.on('end', () => resolve());
          stream.on('error', () => resolve());
        });
      } catch {}
    }

    const uniqueKeys = Array.from(new Set(keysToDelete));
    if (uniqueKeys.length > 0) {
      await client.del(...uniqueKeys);
      console.log(`🧹 [Upstash Redis] ${uniqueKeys.length} chaves de caixas invalidadas (${motivo || 'Operação realizada'}).`);
    }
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
    if (!raw) return null;
    return JSON.parse(raw);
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
export async function getDurableCaixasRevision(): Promise<string | null> {
  const client = getRedisClient();
  if (!client) return null;
  try {
    const { CAIXAS_DURABLE_KEY } = await import('./caixasUpstashCache');
    return await client.hget(CAIXAS_DURABLE_KEY, '__revision');
  } catch { return null; }
}

export async function confirmarAlteracoesCaixasUpstash(items: any[], deleted: any[] = []): Promise<void> {
  await persistConfirmedCaixas(getRedisClient(), items, deleted);
}
