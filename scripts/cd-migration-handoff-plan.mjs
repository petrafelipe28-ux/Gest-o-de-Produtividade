// Pure compiler. No network and no activation, imports every live ID without inventing dates/items.
import {reconcile,requireImportable,digest,stable} from './cd-migration-reconcile.mjs';
import {buildPartitionedSnapshot} from '../server/launchSnapshotRecovery.ts';
import {launchAliasKeys} from '../server/launchIdentity.ts';
import {parseCaixasPendentes,combinarCaixasPendentes} from '../server/caixasImportacaoPendente.ts';
export function compileHandoff(snapshot,baseRows,overlayRows,metadata){
 const result=requireImportable(reconcile(snapshot)),records=[...result.records],keys=new Set(records.map(r=>r.collection+'/'+r.id));
 const add=(collection,id,data)=>{const key=collection+'/'+id;if(keys.has(key))throw Error('handoff_duplicate_destination');keys.add(key);records.push({collection,id,data});};
 const ids=new Set(),codes=new Set();for(const row of [...baseRows,...overlayRows]){
  if(!row?.id||!row.caixa||!row.pedido||!Number.isSafeInteger(row.itens)||row.itens<1||ids.has(row.id)||codes.has(row.caixa.trim().toUpperCase()))throw Error('handoff_duplicate_or_invalid_box');ids.add(row.id);codes.add(row.caixa.trim().toUpperCase());
 }
 const omitHistoricalBoxes=metadata.boxesScope==='empty-authorized'&&metadata.omitHistoricalBoxes===true;
 const pendingKey='caixas:importacao:pendentes:20261203';
 if(omitHistoricalBoxes&&!Object.hasOwn(snapshot.strings,pendingKey))throw Error('pending_box_source_unverified');
 const pendingRaw=Object.hasOwn(snapshot.strings,pendingKey)?snapshot.strings[pendingKey]:'[]';
 if(typeof pendingRaw!=='string'||!pendingRaw.trim())throw Error('pending_box_source_invalid');
 const pending=pendingRaw==='[]'?[]:parseCaixasPendentes(pendingRaw);
 if(omitHistoricalBoxes&&(baseRows.length||overlayRows.length||pending.length))throw Error('empty_box_scope_conflicts_with_source_or_pending');
 const boxes=combinarCaixasPendentes([...baseRows,...overlayRows],pending);
 if(!boxes.length&&metadata.boxesScope!=='empty-authorized')throw Error('empty_box_scope_not_authorized');
 if(boxes.length&&metadata.boxesScope==='empty-authorized')throw Error('empty_box_scope_mismatch');
 if(metadata.boxesScope!==undefined&&!['full','reduced-authorized','empty-authorized'].includes(metadata.boxesScope))throw Error('invalid_box_scope');
 const launchRows=records.filter(r=>r.collection==='lancamentos').map(r=>r.data);
 const boxDigest=digest(stable(boxes)),boxRevision='1:'+boxDigest;
 const boxSnapshot=buildPartitionedSnapshot(boxes,'boxes',1,boxRevision),launchSnapshot=buildPartitionedSnapshot(launchRows,'launches',0,'0:imported');
 for(const [collection,snap] of [['_canonical_caixas_snapshots',boxSnapshot],['_launch_snapshots',launchSnapshot]]){
  snap.parts.forEach((part,i)=>add(collection,snap.manifest.digest+'-p'+i,part));add(collection,snap.manifest.digest,snap.manifest);
 }
 add('config','caixas_base_revision',{revision:boxRevision,updatedAt:metadata.frozenAt});
 add('config','caixas_recovery_snapshot',{snapshot:boxSnapshot.manifest.digest});
 add('config','lancamentos_recovery_revision',{sequence:0,revision:'0:imported',snapshot:launchSnapshot.manifest.digest});
 const buckets=new Map();for(const row of launchRows)for(const key of launchAliasKeys(row)){
  const id=key.slice(0,2),owners=buckets.get(id)||{};if(owners[key]&&owners[key]!==row.id)throw Error('handoff_alias_collision');owners[key]=row.id;buckets.set(id,owners);
 }
 for(const [id,owners] of buckets)add('config','lancamentos_aliases_'+id,{version:1,owners});
 const intervals=(snapshot.hashes['cd:produtividade:intervalos-excluidos:v1']?.entries||[]).map(([,raw])=>JSON.parse(raw));
 if(intervals.some(r=>!r.operadorId||!r.intervaloId||!r.administradorId||!Number.isFinite(Date.parse(r.excluidoEm))))throw Error('handoff_invalid_interval_exclusion');
 add('config','intervalos_excluidos',{registros:intervals});
 const states={};for(const [key,raw] of Object.entries(snapshot.strings))if(key.startsWith('operador:estado_atividade:')){
  const state=JSON.parse(raw);if(state.operadorId!==key.slice('operador:estado_atividade:'.length)||!['ativo','encerrado'].includes(state.status))throw Error('handoff_invalid_activity');states[state.operadorId]=state;
 }
 add('config','estados_atividade_operadores',{estados:states});
 // The authoritative interval cache reflects resets/deletions. Receipts retain
 // their original interval for audit, but must not resurrect physically removed intervals.
 const resetRows=JSON.parse(snapshot.strings['upstash:reinicios_produtividade']),cachedTimes=JSON.parse(snapshot.strings['upstash:tempos_operacao']);
 const deletedTimes=[];
 for(let i=records.length-1;i>=0;i--){const rec=records[i];if(rec.collection!=='tempos_operacao'||cachedTimes.some(t=>t.id===rec.id))continue;
  const t=rec.data,at=Date.parse(t.timestampConfirmacao),day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
  const reset=resetRows.some(r=>at<=r.timestampReinicioMs&&day>=r.dataInicio&&day<=r.dataFim&&(r.tipoEscopo==='todos'||r.colaboradorId===t.operadorId));
  if(reset){deletedTimes.push(rec);records.splice(i,1);} // Retained below as immutable audit, never silently discarded.
 }
 for(const r of deletedTimes)add('config','migration_removed_time_'+r.id,{row:r.data,reason:'previous_productivity_reset'});
 const times=new Map();for(const rec of records.filter(r=>r.collection==='tempos_operacao')){const t=rec.data,old=times.get(t.operadorId);if(!old||Date.parse(t.timestampConfirmacao)>Date.parse(old.timestampConfirmacao))times.set(t.operadorId,t);}
 for(const [operatorId,tempo] of times)add('config','ultimo_lote_'+digest(operatorId),{tempo});
 add('config','migration_pending_caixas',{payload:pendingRaw});
 // Archive raw receipts, legacy envelopes, pending imports and auxiliary queue
 // separately. No destructive attempt to resolve ambiguous old deletions.
 const ambiguous=(snapshot.hashes['upstash:caixas_base:confirmed_changes:v1']?.entries||[]).flatMap(([code,raw])=>{const x=JSON.parse(raw);return !Object.hasOwn(x,'item')?[{code,record:x}]:[];});
 add('config','migration_unresolved_box_envelopes',{records:ambiguous,status:'quarantined_not_applied'});
 const source={baseRevision:metadata.baseRevision,baseCount:metadata.baseCount,overlayRevision:metadata.overlayRevision,overlayCount:metadata.overlayCount,overlayReceipts:metadata.overlayReceipts,journalRevision:result.sourceRevision,frozenAt:metadata.frozenAt};
 if(!omitHistoricalBoxes&&(baseRows.length!==source.baseCount||overlayRows.length!==source.overlayCount))throw Error('handoff_box_source_count');
 return {records,result,boxSnapshot,launchSnapshot,source,pendingDigest:digest(pendingRaw),summary:{...result.summary,canonicalLaunches:launchRows.length,canonicalBoxes:boxes.length,pendingPromoted:boxes.length-baseRows.length-overlayRows.length,aliasBuckets:buckets.size,activityStates:Object.keys(states).length,excludedIntervals:intervals.length,resetTimesNotResurrected:deletedTimes.length,ambiguousBoxesQuarantined:ambiguous.length},certificateFields:{version:1,status:'active',project:'cd-produtividade',database:'(default)',source,compactDigest:boxSnapshot.manifest.digest,caixasRevision:boxRevision,launchSnapshot:launchSnapshot.manifest.digest,launchCount:launchRows.length,boxCount:boxes.length,...(metadata.boxesScope?{boxesScope:metadata.boxesScope}:{}),canonicalVerified:true,pendingDigest:digest(pendingRaw)}};
}
