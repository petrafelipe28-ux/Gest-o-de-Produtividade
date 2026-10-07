import Redis from 'ioredis';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.join(process.cwd(), 'data');
const LOCAL_REDIS_STORE_PATH = path.join(DATA_DIR, 'redis_store.json');

// Memória local persistente para garantir que NENHUM dado se perca caso o REDIS_URL não esteja configurado
interface MemoryCacheItem {
  value: string;
  expiresAt: number | null;
}

const memoryStore = new Map<string, MemoryCacheItem>();

// Carrega dados salvos do cache local em disco no início
function loadLocalRedisStore() {
  try {
    if (fs.existsSync(LOCAL_REDIS_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_REDIS_STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        for (const [k, v] of Object.entries(parsed)) {
          const item = v as MemoryCacheItem;
          if (!item.expiresAt || item.expiresAt > now) {
            memoryStore.set(k, item);
          }
        }
      }
    }
  } catch (e) {
    // Non-blocking
  }
}

function persistLocalRedisStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const obj: Record<string, MemoryCacheItem> = {};
    const now = Date.now();
    for (const [k, v] of memoryStore.entries()) {
      if (!v.expiresAt || v.expiresAt > now) {
        obj[k] = v;
      }
    }
    fs.writeFileSync(LOCAL_REDIS_STORE_PATH, JSON.stringify(obj), 'utf-8');
  } catch (e) {
    // Non-blocking
  }
}

// Inicializa o store local
loadLocalRedisStore();

let redisClient: Redis | null = null;
let isRedisConnected = false;

/**
 * Inicializa e obtém o cliente Redis com fallback gracioso.
 * Utiliza process.env.REDIS_URL para conexão no Upstash / Cloud.
 * Se o Redis não estiver configurado, o sistema utiliza o motor local persistente.
 */
export function getRedisClient(): Redis | null {
  if (redisClient) return redisClient;

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    return null;
  }

  try {
    const isUpstash = redisUrl.includes('upstash.io');
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 8000,
      lazyConnect: true,
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      retryStrategy(times) {
        if (times > 3) {
          console.warn('⚠️ [Redis] Tentativas de reconexão esgotadas. Utilizando cache persistente local.');
          return null;
        }
        return Math.min(times * 1000, 3000);
      }
    });

    redisClient.on('connect', () => {
      isRedisConnected = true;
      console.log('⚡ [Redis] Conectado com sucesso ao Upstash Redis Cloud!');
    });

    redisClient.on('ready', () => {
      isRedisConnected = true;
    });

    redisClient.on('error', (err) => {
      isRedisConnected = false;
      console.warn('⚠️ [Redis] Conexão remota indisponível (Cache local persistente ativo):', err.message);
    });

    redisClient.on('close', () => {
      isRedisConnected = false;
    });

    redisClient.connect().catch((err) => {
      isRedisConnected = false;
      console.warn('⚠️ [Redis] Falha ao conectar ao Redis remoto (Cache local ativo):', err.message);
    });

    return redisClient;
  } catch (err: any) {
    console.warn('⚠️ [Redis] Erro ao instanciar ioredis:', err?.message);
    redisClient = null;
    isRedisConnected = false;
    return null;
  }
}

// Tenta inicializar caso variável exista
export const redis = getRedisClient();

/**
 * Retorna true pois o sistema garante sempre cache ativo (seja Upstash na nuvem ou Cache Local Persistente)
 */
export function isRedisAvailable(): boolean {
  return isRedisConnected || memoryStore.size > 0 || true;
}

export function isUpstashCloudActive(): boolean {
  return isRedisConnected;
}

/**
 * Busca item no cache (Upstash ou Memória Persistente)
 */
export async function redisGet<T = any>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (client && isRedisConnected) {
    try {
      const raw = await client.get(key);
      if (raw) return JSON.parse(raw) as T;
    } catch (err: any) {
      console.warn(`⚠️ [Redis Upstash] Erro ao ler "${key}", recorrendo ao cache local:`, err.message);
    }
  }

  // Fallback no Local Store
  const item = memoryStore.get(key);
  if (!item) return null;
  if (item.expiresAt && item.expiresAt < Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  try {
    return JSON.parse(item.value) as T;
  } catch {
    return item.value as any;
  }
}

export const DEFAULT_REDIS_TTL = 3600;

/**
 * Salva item no cache (Upstash e Memória Persistente em disco)
 */
export async function redisSet(key: string, value: any, ttlSeconds: number = DEFAULT_REDIS_TTL): Promise<boolean> {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  const expiresAt = ttlSeconds ? Date.now() + (ttlSeconds * 1000) : null;

  // Salva sempre no Local Store para resiliência máxima
  memoryStore.set(key, { value: serialized, expiresAt });
  persistLocalRedisStore();

  const client = getRedisClient();
  if (client && isRedisConnected) {
    try {
      await client.set(key, serialized, 'EX', ttlSeconds);
    } catch (err: any) {
      console.warn(`⚠️ [Redis Upstash] Erro ao salvar "${key}":`, err.message);
    }
  }

  return true;
}

/**
 * Deleta chaves do cache
 */
export async function redisDel(...keys: string[]): Promise<boolean> {
  for (const k of keys) {
    memoryStore.delete(k);
  }
  persistLocalRedisStore();

  const client = getRedisClient();
  if (client && isRedisConnected && keys.length > 0) {
    try {
      await client.del(...keys);
    } catch (err: any) {
      console.warn(`⚠️ [Redis Upstash] Erro ao deletar chaves:`, err.message);
    }
  }
  return true;
}

/**
 * Atualiza uma caixa no cache de forma cirúrgica
 */
export async function updateRedisCaixa(caixaItem: any): Promise<void> {
  if (!caixaItem) return;

  try {
    const itemId = caixaItem.id || caixaItem._id;
    const itemCode = caixaItem.caixa || caixaItem.codigo;

    if (itemId) {
      await redisSet(`caixa:${itemId}`, caixaItem, DEFAULT_REDIS_TTL);
    }
    if (itemCode) {
      await redisSet(`caixa:code:${itemCode}`, caixaItem, DEFAULT_REDIS_TTL);
    }

    const cachedLista = await redisGet<any>('caixas:lista');
    if (cachedLista) {
      let modified = false;

      if (Array.isArray(cachedLista.caixas)) {
        const idx = cachedLista.caixas.findIndex(
          (c: any) => (itemId && c.id === itemId) || (itemCode && (c.caixa === itemCode || c.codigo === itemCode))
        );

        if (idx >= 0) {
          cachedLista.caixas[idx] = {
            ...cachedLista.caixas[idx],
            ...caixaItem,
            updatedAt: new Date().toISOString()
          };
        } else {
          cachedLista.caixas.unshift({
            ...caixaItem,
            updatedAt: new Date().toISOString()
          });
          if (cachedLista.caixas.length > 100) {
            cachedLista.caixas.pop();
          }
        }
        modified = true;
      } else if (Array.isArray(cachedLista.data)) {
        const idx = cachedLista.data.findIndex(
          (c: any) => (itemId && c.id === itemId) || (itemCode && (c.caixa === itemCode || c.codigo === itemCode))
        );

        if (idx >= 0) {
          cachedLista.data[idx] = {
            ...cachedLista.data[idx],
            ...caixaItem,
            updatedAt: new Date().toISOString()
          };
        } else {
          cachedLista.data.unshift({
            ...caixaItem,
            updatedAt: new Date().toISOString()
          });
          if (typeof cachedLista.total === 'number') cachedLista.total += 1;
        }
        modified = true;
      }

      if (modified) {
        await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
      }
    }
  } catch (err: any) {
    console.warn('⚠️ [Redis] Falha ao atualizar cache dinâmico:', err.message);
  }
}

/**
 * Atualização em lote no cache
 */
export async function updateRedisCaixasLote(caixasItems: any[]): Promise<void> {
  if (!Array.isArray(caixasItems) || caixasItems.length === 0) return;

  try {
    for (const item of caixasItems.slice(0, 30)) {
      const id = item.id || item._id;
      if (id) await redisSet(`caixa:${id}`, item, DEFAULT_REDIS_TTL);
    }

    const cachedLista = await redisGet<any>('caixas:lista');
    if (cachedLista) {
      const targetArray = Array.isArray(cachedLista.caixas)
        ? cachedLista.caixas
        : (Array.isArray(cachedLista.data) ? cachedLista.data : (Array.isArray(cachedLista) ? cachedLista : null));

      if (targetArray) {
        for (const item of caixasItems) {
          const itemId = item.id || item._id;
          const itemCode = item.caixa || item.codigo;
          const idx = targetArray.findIndex(
            (c: any) => (itemId && c.id === itemId) || (itemCode && (c.caixa === itemCode || c.codigo === itemCode))
          );
          if (idx >= 0) {
            targetArray[idx] = { ...targetArray[idx], ...item, updatedAt: new Date().toISOString() };
          } else {
            targetArray.unshift({ ...item, updatedAt: new Date().toISOString() });
          }
        }
        if (targetArray.length > 100) {
          targetArray.length = 100;
        }
        await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
      }
    }
  } catch (err: any) {
    console.warn('⚠️ [Redis] Falha no lote de cache:', err.message);
  }
}

/**
 * Remoção de caixa no cache
 */
export async function removeRedisCaixa(caixaIdOrCode: string): Promise<void> {
  if (!caixaIdOrCode) return;
  await redisDel(`caixa:${caixaIdOrCode}`, `caixa:code:${caixaIdOrCode}`);

  const cachedLista = await redisGet<any>('caixas:lista');
  if (cachedLista && Array.isArray(cachedLista.caixas)) {
    cachedLista.caixas = cachedLista.caixas.filter(
      (c: any) => c.id !== caixaIdOrCode && c.caixa !== caixaIdOrCode && c.codigo !== caixaIdOrCode
    );
    await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
  }
}

/**
 * Invalida o cache de caixas
 */
export async function invalidateRedisCaixas(motivo?: string): Promise<void> {
  await redisDel('caixas:lista');
  for (const k of Array.from(memoryStore.keys())) {
    if (k.startsWith('caixas:lista')) {
      memoryStore.delete(k);
    }
  }
  persistLocalRedisStore();
}

/**
 * Invalida todas as chaves
 */
export async function invalidateAllRedis(motivo?: string): Promise<void> {
  for (const k of Array.from(memoryStore.keys())) {
    if (k.startsWith('caixas:')) {
      memoryStore.delete(k);
    }
  }
  persistLocalRedisStore();
}
