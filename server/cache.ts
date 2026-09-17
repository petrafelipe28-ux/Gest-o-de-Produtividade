import NodeCache from 'node-cache';

/**
 * Cache Inteligente em Memória com TTL (node-cache)
 * - TTL padrão de 1200 segundos (20 minutos)
 * - Checagem periódica a cada 120 segundos
 * - useClones: false para alta performance e menor consumo de RAM
 */
export const myCache = new NodeCache({
  stdTTL: 1200,
  checkperiod: 120,
  useClones: false
});

/**
 * Invalida todo o cache em memória após gravações (POST, PUT, DELETE, Importações).
 * Garante que a próxima requisição de leitura busque dados frescos sem defasagem.
 */
export function invalidateCache(motivo?: string): void {
  const chavesAntes = myCache.keys().length;
  myCache.flushAll();
  console.log(`🧹 [Invalidação de Cache] myCache.flushAll() executado (${motivo || 'Gravação'}). ${chavesAntes} chaves invalidadas.`);
}
