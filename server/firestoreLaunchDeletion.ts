import type {Lancamento,TempoOperacao} from '../src/types.ts';

/** Pure deletion plan. Never mutate authoritative rows before a successful CAS. */
export function planFreshLaunchDeletion(lancamentos:Lancamento[],tempos:TempoOperacao[],ids:string[]){
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)
  throw Object.assign(Error('FIRESTORE_OPERATIONAL_INVALID_DELETE'),{statusCode:400});
 const selected=new Set(ids);
 const removed=lancamentos.filter(row=>selected.has(row.id));
 const remaining=lancamentos.filter(row=>!selected.has(row.id));
 const remainingLots=new Set(remaining.filter(row=>row.loteConfirmacaoId).map(row=>JSON.stringify([row.separador_id,row.loteConfirmacaoId])));
 const removedLots=new Map<string,{operadorId:string;loteId:string;timestampConfirmacao:string}>();
 for(const row of removed){
  if(!row.loteConfirmacaoId)continue;
  const key=JSON.stringify([row.separador_id,row.loteConfirmacaoId]);
  if(!remainingLots.has(key)&&!removedLots.has(key))removedLots.set(key,{operadorId:row.separador_id,loteId:row.loteConfirmacaoId,timestampConfirmacao:row.loteConfirmadoEm||row.data});
 }
 const markedLots=new Set<string>();
 const nextTimes=tempos.map(time=>{
  const key=JSON.stringify([time.operadorId,time.loteId]);
  if(!removedLots.has(key))return time;
  markedLots.add(key);
  return {...time,loteExcluido:true};
 });
 for(const [key,lote] of removedLots){
  if(markedLots.has(key))continue;
  nextTimes.push({id:`deleted_${encodeURIComponent(lote.operadorId)}_${lote.loteId}`,operadorId:lote.operadorId,loteId:lote.loteId,timestampConfirmacao:lote.timestampConfirmacao,loteExcluido:true,nomeOperador:'',tempoOciosoMs:0,pausaDetectada:false,createdAt:lote.timestampConfirmacao});
 }
 if(new Set(nextTimes.map(time=>time.id)).size!==nextTimes.length)throw Error('FIRESTORE_OPERATIONAL_DUPLICATE_TIME');
 return {removed,remaining,nextTimes};
}
