import NodeCache from 'node-cache';
import { invalidateRedisCaixas } from './redis.js';


export const myCache = new NodeCache({
  stdTTL: 1200,
  checkperiod: 120,
  useClones: false
});


export function invalidateCache(motivo?: string): void {
  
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


  invalidateRedisCaixas(motivo).catch(err => {
    console.warn('⚠️ [Redis] Falha ao renovar TTL no Redis:', err?.message);
  });
}

