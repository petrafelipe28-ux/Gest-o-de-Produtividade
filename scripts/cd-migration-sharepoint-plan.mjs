// Offline draft only: held pending events require external reconciliation before dispatch.
import {createHash} from 'node:crypto';
const pendingKey='sharepoint:pedidos:outbox:v1',ackKey='sharepoint:pedidos:ack:v1';
const fields=['tipo_evento','operacao','pedido','caixa','colaborador','itens','data','hora','timestamp','supervisor','observacao'];
const safeId=x=>typeof x==='string'&&x.length>0&&x.length<=150&&!x.includes('/')&&!['.','..'].includes(x)&&!/^__.*__$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
export function compileSharePointDraft(snapshot,frozenAt){
 if(!Number.isFinite(Date.parse(frozenAt)))throw Error('sharepoint_freeze_invalid');
 const parse=(key)=>{const entries=snapshot?.hashes?.[key]?.entries;if(!Array.isArray(entries))throw Error('sharepoint_source_state_unverified');const result=new Map();for(const pair of entries){if(!Array.isArray(pair)||pair.length!==2||!safeId(pair[0])||typeof pair[1]!=='string'||result.has(pair[0]))throw Error('sharepoint_source_invalid');result.set(pair[0],pair[1]);}return result;};
 const pending=parse(pendingKey),acks=parse(ackKey),records=[];let sameEvent=0;
 for(const [pedido,chave] of acks){if(!/^[a-f0-9]{64}$/.test(chave))throw Error('sharepoint_ack_invalid');records.push({collection:'_sharepoint_ack',id:pedido,data:{pedido,chave_evento:chave,ackedAt:null,migrationCapturedAt:frozenAt}});}
 for(const [pedido,raw] of pending){
  let event;try{event=JSON.parse(raw);}catch{throw Error('sharepoint_event_invalid');}
  if(!event||Array.isArray(event)||Object.keys(event).length!==fields.length+1||fields.some(k=>!Object.hasOwn(event,k))||event.pedido!==pedido||!['UPSERT','DELETE'].includes(event.operacao)||event.tipo_evento!==(event.operacao==='UPSERT'?'LANCAMENTO_EXPEDICAO':'LANCAMENTO_EXCLUIDO')||!Number.isFinite(event.itens)||!Number.isFinite(Date.parse(event.timestamp))||fields.filter(k=>k!=='itens').some(k=>typeof event[k]!=='string')||!/^[a-f0-9]{64}$/.test(event.chave_evento||''))throw Error('sharepoint_event_invalid');
  const body=Object.fromEntries(fields.map(k=>[k,event[k]]));if(hash(JSON.stringify(body))!==event.chave_evento)throw Error('sharepoint_event_hash_invalid');
  if(acks.get(pedido)===event.chave_evento)sameEvent++;
  records.push({collection:'_sharepoint_outbox',id:pedido,data:{pedido,chave_evento:event.chave_evento,event,createdAt:null,leaseOwner:null,leaseExpiresAt:0,attempts:0,retryAt:0,status:'permanent',lastError:'migration_reconciliation_required',migrationCapturedAt:frozenAt}});
 }
 return {records,summary:{pending:pending.size,acks:acks.size,pendingMatchingAck:sameEvent,held:pending.size},dispatchAuthorized:false,requiresRemoteReconciliation:true};
}
