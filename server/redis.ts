import Redis from 'ioredis';

let redisClient: Redis | null = null;
let isRedisConnected = false;

/**
 * Inicializa e obtém o cliente Redis com fallback gracioso.
 * Utiliza process.env.REDIS_URL para conexão no Render / VPS / Cloud.
 * Se o Redis não estiver configurado ou estiver fora do ar, o sistema não trava
 * e continua operando consultando diretamente o banco de dados.
 */
export function getRedisClient(): Redis | null {
  if (redisClient) return redisClient;

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.log('ℹ️ [Redis] Variável REDIS_URL não configurada. Operando em modo de fallback direto para Firestore.');
    return null;
  }

  try {
    const isUpstash = redisUrl.includes('upstash.io');
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 8000,
      lazyConnect: true,
      // Se for URL Upstash (rediss://), habilita TLS com compatibilidade
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      retryStrategy(times) {
        if (times > 3) {
          console.warn('⚠️ [Redis] 3 tentativas de reconexão falharam. Ativando fallback automático para o Firestore.');
          return null;
        }
        return Math.min(times * 1000, 3000);
      }
    });

    redisClient.on('connect', () => {
      isRedisConnected = true;
      console.log('[Redis] Conectado com sucesso ao Upstash!');
    });

    redisClient.on('ready', () => {
      isRedisConnected = true;
    });

    redisClient.on('error', (err) => {
      isRedisConnected = false;
      console.warn('⚠️ [Redis] Erro de conexão com Redis (Fallback Firestore ativado):', err.message);
    });

    redisClient.on('close', () => {
      isRedisConnected = false;
    });

    // Conexão assíncrona não bloqueante no boot
    redisClient.connect().catch((err) => {
      isRedisConnected = false;
      console.warn('⚠️ [Redis] Conexão inicial com Redis falhou (Fallback Firestore ativo):', err.message);
    });

    return redisClient;
  } catch (err: any) {
    console.warn('⚠️ [Redis] Falha ao instanciar cliente ioredis:', err?.message);
    redisClient = null;
    isRedisConnected = false;
    return null;
  }
}

/**
 * Cliente Redis exportado
 */
export const redis = getRedisClient();

/**
 * Verifica se a conexão com o Redis está pronta e ativa
 */
export function isRedisAvailable(): boolean {
  return isRedisConnected && redisClient !== null;
}

/**
 * Busca item no Redis retornando o objeto parseado (Cache Hit) ou null (Cache Miss / Fallback)
 */
export async function redisGet<T = any>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (!client || !isRedisConnected) return null;

  try {
    const raw = await client.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (err: any) {
    console.warn(`⚠️ [Redis] Erro ao ler chave "${key}":`, err.message);
    return null;
  }
}

/**
 * Salva item no Redis com TTL em segundos (padrão 600s = 10 minutos)
 */
export async function redisSet(key: string, value: any, ttlSeconds: number = 600): Promise<boolean> {
  const client = getRedisClient();
  if (!client || !isRedisConnected) return false;

  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    await client.set(key, serialized, 'EX', ttlSeconds);
    return true;
  } catch (err: any) {
    console.warn(`⚠️ [Redis] Erro ao salvar chave "${key}":`, err.message);
    return false;
  }
}

/**
 * Deleta uma ou mais chaves específicas do Redis
 */
export async function redisDel(...keys: string[]): Promise<boolean> {
  const client = getRedisClient();
  if (!client || !isRedisConnected || keys.length === 0) return false;

  try {
    await client.del(...keys);
    return true;
  } catch (err: any) {
    console.warn(`⚠️ [Redis] Erro ao excluir chave(s) ${keys.join(', ')}:`, err.message);
    return false;
  }
}

/**
 * Invalidação padrão do cache de caixas:
 * Deleta a chave 'caixas:lista' e variações 'caixas:*'
 */
export async function invalidateRedisCaixas(motivo?: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !isRedisConnected) return;

  try {
    // 1. Deleta a chave exata solicitada
    await client.del('caixas:lista');

    // 2. Procura e remove chaves correlatas com padrão caixas:*
    const keys = await client.keys('caixas:*');
    if (keys.length > 0) {
      await client.del(...keys);
    }
    console.log(`🧹 [Redis] Cache caixas:lista invalidado com sucesso. (${motivo || 'Mutação'})`);
  } catch (err: any) {
    console.warn('⚠️ [Redis] Erro ao invalidar cache caixas:lista:', err.message);
  }
}
