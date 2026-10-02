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
 * TTL padrão de 3600 segundos (60 minutos) para manter o cache aquecido
 * e eliminar consultas excessivas (leituras) no Firestore.
 */
export const DEFAULT_REDIS_TTL = 3600;

/**
 * Salva item no Redis com TTL em segundos (padrão 3600s = 60 minutos)
 */
export async function redisSet(key: string, value: any, ttlSeconds: number = DEFAULT_REDIS_TTL): Promise<boolean> {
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
 * Renova o TTL de uma chave existente no Redis (padrão 3600s)
 */
export async function redisTouch(key: string, ttlSeconds: number = DEFAULT_REDIS_TTL): Promise<boolean> {
  const client = getRedisClient();
  if (!client || !isRedisConnected) return false;

  try {
    await client.expire(key, ttlSeconds);
    return true;
  } catch (err: any) {
    console.warn(`⚠️ [Redis] Erro ao renovar TTL da chave "${key}":`, err.message);
    return false;
  }
}

/**
 * Atualização Estratégica do Cache (sem reset total):
 * Ao criar ou atualizar uma caixa, atualiza o item individual no Redis (caixa:{id})
 * e atualiza/insere diretamente dentro da lista em cache (caixas:lista)
 * SEM deletar a chave inteira, evitando picos de Cache Miss e leituras no Firestore.
 */
export async function updateRedisCaixa(caixaItem: any): Promise<void> {
  if (!caixaItem) return;
  const client = getRedisClient();
  if (!client || !isRedisConnected) return;

  try {
    const itemId = caixaItem.id || caixaItem._id;
    const itemCode = caixaItem.caixa || caixaItem.codigo;

    // 1. Atualiza o documento individual no Redis (caixa:{id} e caixa:code:{code})
    if (itemId) {
      await redisSet(`caixa:${itemId}`, caixaItem, DEFAULT_REDIS_TTL);
    }
    if (itemCode) {
      await redisSet(`caixa:code:${itemCode}`, caixaItem, DEFAULT_REDIS_TTL);
    }

    // 2. Atualiza a lista geral 'caixas:lista' diretamente no Redis sem invalidar
    const cachedLista = await redisGet<any>('caixas:lista');
    if (cachedLista) {
      let modified = false;

      // Formato A: Objeto com array de caixas ({ caixas: [...], ultimoId, temMais })
      if (Array.isArray(cachedLista.caixas)) {
        const idx = cachedLista.caixas.findIndex(
          (c: any) => (itemId && c.id === itemId) || (itemCode && (c.caixa === itemCode || c.codigo === itemCode))
        );

        if (idx >= 0) {
          // Update in-place
          cachedLista.caixas[idx] = {
            ...cachedLista.caixas[idx],
            ...caixaItem,
            updatedAt: new Date().toISOString()
          };
        } else {
          // Inserção / Bipagem: Adiciona no início da lista (unshift)
          cachedLista.caixas.unshift({
            ...caixaItem,
            updatedAt: new Date().toISOString()
          });
          // Limita para manter tamanho seguro de memória
          if (cachedLista.caixas.length > 100) {
            cachedLista.caixas.pop();
          }
        }
        modified = true;
      }
      // Formato B: Objeto com array data ({ data: [...], total, ... })
      else if (Array.isArray(cachedLista.data)) {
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
          if (typeof cachedLista.total === 'number') {
            cachedLista.total += 1;
          }
          if (typeof cachedLista.totalBase === 'number') {
            cachedLista.totalBase += 1;
          }
          if (typeof cachedLista.totalPendentes === 'number') {
            cachedLista.totalPendentes += 1;
          }
        }
        modified = true;
      }
      // Formato C: Array direto de caixas ([...])
      else if (Array.isArray(cachedLista)) {
        const idx = cachedLista.findIndex(
          (c: any) => (itemId && c.id === itemId) || (itemCode && (c.caixa === itemCode || c.codigo === itemCode))
        );

        if (idx >= 0) {
          cachedLista[idx] = {
            ...cachedLista[idx],
            ...caixaItem,
            updatedAt: new Date().toISOString()
          };
        } else {
          cachedLista.unshift({
            ...caixaItem,
            updatedAt: new Date().toISOString()
          });
        }
        modified = true;
      }

      if (modified) {
        await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
      }
    } else {
      // Se a lista não existia, cria a estrutura inicial com a caixa para já servir a próxima consulta
      await redisSet('caixas:lista', {
        caixas: [{ ...caixaItem, updatedAt: new Date().toISOString() }],
        ultimoId: itemId || null,
        temMais: false
      }, DEFAULT_REDIS_TTL);
    }

    console.log('[CACHE UPDATE] Objeto atualizado no Redis sem invalidação total.');
  } catch (err: any) {
    console.warn('⚠️ [Redis] Falha ao atualizar cache dinâmico:', err.message);
  }
}

/**
 * Atualização Estratégica em Lote no Cache do Redis:
 * Atualiza múltiplos registros de uma só vez na lista em memória e renova o TTL
 */
export async function updateRedisCaixasLote(caixasItems: any[]): Promise<void> {
  if (!Array.isArray(caixasItems) || caixasItems.length === 0) return;
  const client = getRedisClient();
  if (!client || !isRedisConnected) return;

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
        let newInsertedCount = 0;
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
            newInsertedCount++;
          }
        }
        if (newInsertedCount > 0) {
          if (typeof cachedLista.total === 'number') cachedLista.total += newInsertedCount;
          if (typeof cachedLista.totalBase === 'number') cachedLista.totalBase += newInsertedCount;
          if (typeof cachedLista.totalPendentes === 'number') cachedLista.totalPendentes += newInsertedCount;
        }
        // Limita o tamanho do cache da lista inicial
        if (targetArray.length > 100) {
          targetArray.length = 100;
        }
        await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
      }
    }
    console.log('[CACHE UPDATE] Objeto atualizado no Redis sem invalidação total.');
  } catch (err: any) {
    console.warn('⚠️ [Redis] Falha no lote de cache dinâmico:', err.message);
  }
}

/**
 * Remoção Estratégica de Caixa no Cache do Redis:
 * Remove o item específico da lista e do registro individual sem resetar a lista inteira
 */
export async function removeRedisCaixa(caixaIdOrCode: string): Promise<void> {
  if (!caixaIdOrCode) return;
  const client = getRedisClient();
  if (!client || !isRedisConnected) return;

  try {
    await redisDel(`caixa:${caixaIdOrCode}`, `caixa:code:${caixaIdOrCode}`);

    const cachedLista = await redisGet<any>('caixas:lista');
    if (cachedLista) {
      let modified = false;

      if (Array.isArray(cachedLista.caixas)) {
        const initialLen = cachedLista.caixas.length;
        cachedLista.caixas = cachedLista.caixas.filter(
          (c: any) => c.id !== caixaIdOrCode && c.caixa !== caixaIdOrCode && c.codigo !== caixaIdOrCode
        );
        if (cachedLista.caixas.length !== initialLen) modified = true;
      } else if (Array.isArray(cachedLista.data)) {
        const initialLen = cachedLista.data.length;
        cachedLista.data = cachedLista.data.filter(
          (c: any) => c.id !== caixaIdOrCode && c.caixa !== caixaIdOrCode && c.codigo !== caixaIdOrCode
        );
        if (cachedLista.data.length !== initialLen) {
          modified = true;
          if (typeof cachedLista.total === 'number') {
            cachedLista.total = Math.max(0, cachedLista.total - 1);
          }
          if (typeof cachedLista.totalBase === 'number') {
            cachedLista.totalBase = Math.max(0, cachedLista.totalBase - 1);
          }
          if (typeof cachedLista.totalPendentes === 'number') {
            cachedLista.totalPendentes = Math.max(0, cachedLista.totalPendentes - 1);
          }
        }
      } else if (Array.isArray(cachedLista)) {
        const initialLen = cachedLista.length;
        const filtered = cachedLista.filter(
          (c: any) => c.id !== caixaIdOrCode && c.caixa !== caixaIdOrCode && c.codigo !== caixaIdOrCode
        );
        if (filtered.length !== initialLen) {
          await redisSet('caixas:lista', filtered, DEFAULT_REDIS_TTL);
          modified = false; // já salvo
        }
      }

      if (modified) {
        await redisSet('caixas:lista', cachedLista, DEFAULT_REDIS_TTL);
      }
    }
    console.log('[CACHE UPDATE] Objeto atualizado no Redis sem invalidação total.');
  } catch (err: any) {
    console.warn('⚠️ [Redis] Falha ao remover item do cache:', err.message);
  }
}

/**
 * Invalida o cache de caixas no Redis para garantir que dados novos sejam servidos imediatamente
 */
export async function invalidateRedisCaixas(motivo?: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !isRedisConnected) return;

  try {
    await client.del('caixas:lista');
    // Busca chaves de paginação e limpa
    const keys = await client.keys('caixas:lista_*');
    if (keys.length > 0) {
      await client.del(...keys);
    }
    console.log(`🧹 [Redis] Cache caixas:lista invalidado com sucesso (${motivo || 'Alteração de dados'}).`);
  } catch (err: any) {
    console.warn('⚠️ [Redis] Erro ao invalidar caixas:lista:', err.message);
  }
}

/**
 * Invalida todas as chaves de listagem no Redis (supervisores, separadores, caixas, lancamentos)
 */
export async function invalidateAllRedis(motivo?: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !isRedisConnected) return;

  try {
    const keys = await client.keys('caixas:*');
    if (keys.length > 0) {
      await client.del(...keys);
    }
    console.log(`🧹 [Redis] Todas as chaves de caixas limpas no Redis (${motivo || 'Limpeza completa'}).`);
  } catch (err: any) {
    console.warn('⚠️ [Redis] Erro ao limpar chaves no Redis:', err.message);
  }
}
