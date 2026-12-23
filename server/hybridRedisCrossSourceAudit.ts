/** Cross-check two independent, read-only Redis launch sources. No cutover authority. */
import {createHash} from 'node:crypto';
import {readCanonicalRedisHistory} from './hybridRedisCanonicalSource';
import {readHistoricalJournalRows} from './hybridHistoricalJournalSource';
import {getRedisClient} from './redis';
import type {HybridRow} from './hybridReadReconciliation';
const fail=(reason:string)=>Object.assign(Error('HYBRID_REDIS_CROSS_AUDIT_BLOCKED: '+reason),{code:'HYBRID_REDIS_CROSS_AUDIT_BLOCKED',statusCode:503});
const digest=(row:HybridRow)=>createHash('sha256').update(JSON.stringify(row)).digest('hex');
export async function auditHybridRedisLaunchSources(sources:{canonical:typeof readCanonicalRedisHistory;journal:typeof readHistoricalJournalRows}={canonical:readCanonicalRedisHistory,journal:readHistoricalJournalRows}){
 const client=getRedisClient();
 if(!client)throw fail('redis_unavailable');
 const before=await client.get('upstash:lancamentos:months:v1');
 const journalBefore=await client.hget('upstash:lancamentos:contingencia:v1','__revision');
 if(typeof journalBefore!=='string'||!/^\d+$/.test(journalBefore))throw fail('journal_revision_missing');
 const [canonical,journal]=await Promise.all([sources.canonical(client),sources.journal()]);
 if(await client.get('upstash:lancamentos:months:v1')!==before)throw fail('manifest_changed_across_sources');
 if(journal.revision!==journalBefore||await client.hget('upstash:lancamentos:contingencia:v1','__revision')!==journalBefore)
  throw fail('journal_changed_across_sources');
 const known=new Map(canonical.rows.map(row=>[row.id,digest(row)]));
 let overlaps=0;const journalOnly:string[]=[];
 for(const row of journal.rows){
  const hash=known.get(row.id);
  if(hash!==undefined){if(hash!==digest(row))throw fail('canonical_journal_collision_'+row.id);overlaps++;}
  else journalOnly.push(row.id);
 }
 return {canonicalCount:canonical.count,journalCount:journal.rows.length,
  overlappingCount:overlaps,journalOnlyCount:journalOnly.length,
  journalOnlyIds:journalOnly.slice(0,100),journalOnlyTruncated:journalOnly.length>100,
  canonicalManifestDigest:canonical.manifestDigest,journalRevision:journal.revision,
  completeHistoricalDatabase:false as const,cutoverCertified:false as const};
}
