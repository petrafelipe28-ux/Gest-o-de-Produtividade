import {resourceBudget} from './resourceBudgetManager';
import {positiveMaterials} from '../src/utils/materialQuantity';
import {createHash,randomUUID} from 'node:crypto';
import {getRedisClient} from './redis';
import type {Lancamento} from '../src/types';
import {checkSharePointAck,isOrderRejection,sharePointRetryDelay} from './sharepointContract';
import {firebasePrimaryTarget} from './migrationAuthority';
import {stageFirestoreOutbox,countFirestoreOutbox,dispatchFirestoreOutbox} from './firestoreSharePointOutbox';

const PENDING='sharepoint:pedidos:outbox:v1';
const ACK='sharepoint:pedidos:ack:v1';
const LOCK='sharepoint:pedidos:worker:v1';
const STAGE="local n=0 for i=1,#ARGV,3 do local p=redis.call('HGET',KEYS[1],ARGV[i]) if p~=ARGV[i+1] and (p or redis.call('HGET',KEYS[2],ARGV[i])~=ARGV[i+2]) then redis.call('HSET',KEYS[1],ARGV[i],ARGV[i+1]) n=n+1 end end return n";
const CONFIRM="redis.call('HSET',KEYS[2],ARGV[1],ARGV[3]) if redis.call('HGET',KEYS[1],ARGV[1])==ARGV[2] then redis.call('HDEL',KEYS[1],ARGV[1]) end return 1";
const UNLOCK="if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0";
// STAGE has at most three Redis calls per event (one argument triple), not per argument.
resourceBudget.registerScript(STAGE,args=>1+3*Math.ceil(Math.max(0,args.length-4)/3));
type Event={tipo_evento:'LANCAMENTO_EXPEDICAO'|'LANCAMENTO_EXCLUIDO';operacao:'UPSERT'|'DELETE';pedido:string;caixa:string;colaborador:string;itens:number;data:string;hora:string;timestamp:string;supervisor:string;observacao:string;chave_evento:string};
type Order=Pick<Lancamento,'pedido'|'caixa'|'separador_nome'|'itens'|'data'|'autor'|'observacoes'|'pedidoPendente'>;
function client(){const c=getRedisClient();if(!c)throw new Error('Redis indisponível para fila SharePoint.');return c;}
// Reuse ICU formatters; creating thousands during reconciliation spikes native RSS.
const outboxDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const outboxTime=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'numeric',minute:'numeric',second:'numeric',hour12:false});
export function makeEvent(row:Order,operation:'UPSERT'|'DELETE'):Event {
  const pedido=String(row.pedido||'').trim();
  if(!pedido || !row.caixa || !Number.isFinite(Date.parse(row.data)) || (operation==='UPSERT'&&positiveMaterials(row.itens)===null)) throw new Error('Lançamento sem identificação ou materiais válidos.');
  const date=new Date(row.data);
  const body={tipo_evento:operation==='UPSERT'?'LANCAMENTO_EXPEDICAO' as const:'LANCAMENTO_EXCLUIDO' as const,operacao:operation,pedido,caixa:row.caixa,colaborador:row.separador_nome,itens:row.itens,data:outboxDate.format(date),hora:outboxTime.format(date),timestamp:row.data,supervisor:row.autor||'Supervisor',observacao:row.observacoes||''};
  return {...body,chave_evento:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
/** A pending event may predate a correction or deletion. Never send a stale
 * UPSERT solely because it was present in Redis. Explicit DELETE remains allowed
 * only when no current launch claims that order. Ambiguous orders are held.
 */
export function createSharePointHistoryGuard(history:readonly Order[]){
  const current=new Map<string,Order|null>(),boxes=new Set<string>();
  for(const row of history){
    if(row.caixa)boxes.add(row.caixa);
    const key=String(row.pedido||'').trim();
    if(!key)continue;
    if(current.has(key)||row.pedidoPendente){current.set(key,null);continue;}
    current.set(key,row);
  }
  return (item:Event)=>{
    if(item.operacao==='DELETE')return !current.has(item.pedido)&&!boxes.has(item.caixa);
    const row=current.get(item.pedido);
    if(item.operacao!=='UPSERT'||!row)return false;
    try{return makeEvent(row,'UPSERT').chave_evento===item.chave_evento;}catch{return false;}
  };
}
export class SharePointOutbox {
  pending=0;
  historyAudit?:{provisorios:number;invalidos:number;ambiguos:number;atualizadoEm:string};
  acknowledged=0;
  lastSync:string|undefined;
  lastStatus:'success'|'error'|'idle'='idle';
  lastMessage='Aguardando confirmação de gravação.';
  private tail:Promise<unknown>=Promise.resolve();
  private running=false;
  private known=new Map<string,string>();
  private cursor='0';
  private page:string[]=[];
  private retry=new Map<string,{event:string;attempts:number;until:number}>();
  private pauseUntil=0;
  private retained=new Set<string>();
  get retainedCount(){return this.retained.size;}
  get deferred(){return this.retry.size;}
  get retryAt(){return this.pauseUntil>Date.now()?new Date(this.pauseUntil).toISOString():undefined;}
  private serialize<T>(f:()=>Promise<T>):Promise<T>{
    const next=this.tail.then(f,f);this.tail=next.catch(()=>{});return next;
  }
  async stage(rows:Order[],operation:'UPSERT'|'DELETE'='UPSERT',force=false,auditHistory=false){
    return this.serialize(async()=>{
      const events=new Map<string,Event>(), ambiguous=new Set<string>();
      let invalid=0,provisional=0;
      for(const row of rows){
        if(row.pedidoPendente){provisional++;continue;} // Never send incomplete orders to SharePoint.
        let event:Event;try{event=makeEvent(row,operation);}catch{invalid++;continue;}
        const previous=events.get(event.pedido);
        if(previous&&previous.chave_evento!==event.chave_evento)ambiguous.add(event.pedido);
        events.set(event.pedido,event);
      }
      for(const pedido of ambiguous)events.delete(pedido);
      if(auditHistory)this.historyAudit={provisorios:provisional,invalidos:invalid,ambiguos:ambiguous.size,atualizadoEm:new Date().toISOString()};
      if(ambiguous.size||invalid)console.warn('[SharePoint] Registros não enfileirados por identificação:',JSON.stringify({ambiguos:ambiguous.size,invalidos:invalid}));
      const list=[...events.values()].filter(e=>force||this.known.get(e.pedido)!==e.chave_evento);
      if(!list.length)return 0;
      if(firebasePrimaryTarget()){
        const queued=await stageFirestoreOutbox(list.map(e=>({pedido:e.pedido,chave_evento:e.chave_evento,event:e as unknown as Record<string,unknown>})));
        for(const e of list)this.known.set(e.pedido,e.chave_evento);
        await this.refresh();
        if(queued)console.info('[SharePoint] Outbox Firestore:',JSON.stringify({enfileirados:queued,pendentes:this.pending,confirmados:this.acknowledged}));
        return queued;
      }
      const c=client();let queued=0;
      for(let i=0;i<list.length;i+=32){
        const chunk=list.slice(i,i+32);
        const args=chunk.flatMap(e=>[e.pedido,JSON.stringify(e),e.chave_evento]);
        queued+=Number(await c.eval(STAGE,2,PENDING,ACK,...args));
        for(const e of chunk)this.known.set(e.pedido,e.chave_evento);
      }
      await this.refresh();
      if(queued)console.info('[SharePoint] Fila durável:',JSON.stringify({enfileirados:queued,pendentes:this.pending,confirmados:this.acknowledged,liberado:process.env.SHAREPOINT_UPSERT_READY==='true'}));
      return queued;
    });
  }
  async refresh(){
    if(firebasePrimaryTarget()){
      const counts=await countFirestoreOutbox();
      this.pending=counts.pending;this.acknowledged=counts.ack;return;
    }
    const c=client();
    [this.pending,this.acknowledged]=await Promise.all([c.hlen(PENDING),c.hlen(ACK)]);
  }
  async dispatch(url:string,getHistory:()=>Order[]){
    if(process.env.SHAREPOINT_MIGRATION_ISOLATED==='true')return;
    if(firebasePrimaryTarget()){
      if(this.running||process.env.SHAREPOINT_UPSERT_READY!=='true'||Date.now()<this.pauseUntil)return;
      this.running=true;
      try{
        const guard=createSharePointHistoryGuard(getHistory());
        const sent=await dispatchFirestoreOutbox(url,(event:any)=>guard(event));
        if(sent){this.lastStatus='success';this.lastMessage='Gravação confirmada pelo fluxo Power Automate.';this.lastSync=new Date().toISOString();}
      }catch{
        this.pauseUntil=Date.now()+300_000;
        this.lastStatus='error';this.lastMessage='Outbox Firestore indisponível; pendências preservadas.';
      }finally{
        await this.refresh().catch(()=>{});
        this.running=false;
      }
      return;
    }
    if(this.running||process.env.SHAREPOINT_UPSERT_READY!=='true'||Date.now()<this.pauseUntil)return;
    this.running=true;
    let c:ReturnType<typeof client>|undefined;const token=randomUUID();let locked=false;
    try{
      c=client();locked=await c.set(LOCK,token,'EX',120,'NX')==='OK';if(!locked)return;
      const guard=createSharePointHistoryGuard(getHistory());
      // Keep cursor and unprocessed keys between ticks; do not always retry page zero.
      // Read the current value before delivery, since a correction can replace an event.
      let sent=0,inspected=0,failures=0;
      while(sent<4&&inspected<40){
        if(!this.page.length){
          const [next,fields]=await c.hscan(PENDING,this.cursor,'COUNT',20);
          this.cursor=next;
          this.page=fields.filter((_,i)=>i%2===0);
          if(!this.page.length)break;
        }
        const key=this.page.shift()!;inspected++;
        const raw=await c.hget(PENDING,key);
        if(!raw){this.retry.delete(key);this.retained.delete(key);continue;}
        const item=JSON.parse(raw) as Event;
        if(!guard(item)){
          this.retained.add(key); // Retain the event for reconciliation; never erase or send stale data.
          continue;
        }
        this.retained.delete(key);
        const previous=this.retry.get(key);
        if(previous?.event===item.chave_evento&&previous.until>Date.now())continue;
        if(previous&&previous.event!==item.chave_evento)this.retry.delete(key);
        sent++;
        const body={...item,Pedido:item.pedido,numero_pedido:item.pedido,NumeroPedido:item.pedido,Caixa:item.caixa,Colaborador:item.colaborador,separador:item.colaborador,Separador:item.colaborador,Materiais:item.itens,materiais:item.itens,Itens:item.itens,ITENS:item.itens,Data:item.data,Hora:item.hora,Supervisor:item.supervisor};
        const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'CD-Logistica-SharePoint-Sync/4.0'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000),redirect:'error'});
        const ack=await response.json().catch(()=>null);
        const reason=checkSharePointAck(response.status,ack,item);
        if(reason){
          this.lastStatus='error';this.lastMessage=reason;failures++;console.warn('[SharePoint] Sem confirmação de gravação; item mantido:',reason);
          if(isOrderRejection(response.status,ack,item)){
            const attempts=(previous?.event===item.chave_evento?previous.attempts:0)+1;
            this.retry.set(key,{event:item.chave_evento,attempts,until:Date.now()+sharePointRetryDelay(attempts)});
            continue;
          }
          // A global or uncertain failure must not release thousands of events.
          this.page.unshift(key);this.pauseUntil=Date.now()+300_000;break;
        }
        await c.eval(CONFIRM,2,PENDING,ACK,key,raw,item.chave_evento);
        this.retry.delete(key);this.retained.delete(key);
        if(!failures){this.lastStatus='success';this.lastMessage='Gravação confirmada pelo fluxo Power Automate.';}
        this.lastSync=new Date().toISOString();
        if(!this.page.length&&this.cursor==='0')break;
      }
    }catch{this.pauseUntil=Date.now()+300_000;this.lastStatus='error';this.lastMessage='Comunicação ou fila indisponível; pendências preservadas.';console.warn('[SharePoint] Comunicação ou fila indisponível; pendências preservadas.');}
    finally{if(c&&locked)await c.eval(UNLOCK,1,LOCK,token).catch(()=>{});await this.refresh().catch(()=>{});this.running=false;}
  }
}
export const sharePointOutbox=new SharePointOutbox();
