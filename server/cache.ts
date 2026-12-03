import NodeCache from 'node-cache';
import { invalidateRedisCaixas } from './redis.js';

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
 * Invalidação Seletiva e Cirúrgica do Cache
 * PRESERVA a lista de caixas e produtos em memória para NUNCA engatilhar
 * recarga completa no Firestore após uma gravação.
 */
export function invalidateCache(motivo?: string): void {
  // Invalida chaves de paginação, filtros, rankings, listagens e estatísticas
  // Preserva a integridade e memória local autoritativa sem fazer recargas pesadas no Firestore
  const allKeys = myCache.keys();
  const keysToInvalidate = allKeys.filter(k => 
    k.startsWith('separadores_') ||
    k.startsWith('supervisores_') ||
    k.startsWith('tempo_ocioso_') ||
    k.startsWith('ranking_') || 
    k.startsWith('stats_') ||
    k.startsWith('caixas_') ||
    k.startsWith('lancamentos_')
  );
  
  if (keysToInvalidate.length > 0) {
    myCache.del(keysToInvalidate);
    console.log(`🧹 [Cache Local] ${keysToInvalidate.length} chaves voláteis renovadas (${motivo || 'Gravação'}).`);
  }

  // Renova TTL do Redis sem apagar caixas:lista
  invalidateRedisCaixas(motivo).catch(err => {
    console.warn('⚠️ [Redis] Falha ao renovar TTL no Redis:', err?.message);
  });
}

