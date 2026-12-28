import {BoundedCache} from './boundedCache';
import {resourceBudget} from './resourceBudgetManager';
import { invalidateRedisCaixas } from './redis.js';

/**
 * Cache derivado em RAM com TTL e LRU
 * - TTL padrão de 1200 segundos (20 minutos)
 * - Limites de 256 chaves e 8 MiB estimados; descarte sob pressão de RAM
 * - useClones: false para alta performance e menor consumo de RAM
 */
export const myCache = new BoundedCache();
resourceBudget.registerCleaner(critical=>myCache.reduce(critical));

/**
 * Invalidação Seletiva e Cirúrgica do Cache
 * PRESERVA a lista de caixas e produtos em memória para NUNCA engatilhar
 * recarga completa no Firestore após uma gravação.
 */
export function invalidateCache(motivo?: string, scope: 'all'|'launches' = 'all'): void {
  // Invalida chaves de paginação, filtros, rankings, listagens e estatísticas
  // Preserva a integridade e memória local autoritativa sem fazer recargas pesadas no Firestore
  const allKeys = myCache.keys();
  const keysToInvalidate = allKeys.filter(k => 
    k.startsWith('separadores_') ||
    (scope==='all' && k.startsWith('supervisores_')) ||
    k.startsWith('tempo_ocioso_') ||
    k.startsWith('ranking_') || 
    k.startsWith('stats_') ||
    (scope==='all' && (k.startsWith('caixas_') || k.includes(':caixas_base_'))) ||
    k.startsWith('lancamentos_')
  );
  
  if (keysToInvalidate.length > 0) {
    myCache.del(keysToInvalidate);
    console.log(`🧹 [Cache Local] ${keysToInvalidate.length} chaves voláteis renovadas (${motivo || 'Gravação'}).`);
  }

  // Base page totals are refreshed on read; launch writes don't change box rows.
  if(scope==='launches'||process.env.REDIS_PRIMARY_TEMPORARY==='true'||process.env.FIRESTORE_BACKEND_TARGET==='cd-produtividade')return;
  invalidateRedisCaixas(motivo).catch(err => {
    console.warn('⚠️ [Redis] Falha ao renovar TTL no Redis:', err?.message);
  });
}


