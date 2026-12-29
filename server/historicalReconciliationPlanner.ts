import {createHash} from 'node:crypto';
// Deterministic historical reconciliation planner. Does not access production.
// Checkpoints are durable only when the caller persists the returned cursor
// atomically with a successful Firestore batch.
export type HistoricalRow={id:string;[key:string]:unknown};
export type HistoricalCheckpoint={version:1;sourceRevision:string;cursor:string|null;processed:number;digest:string;sourceDigest:string};
export type HistoricalBatch={rows:HistoricalRow[];next:HistoricalCheckpoint;complete:boolean};
// Canonical JSON: object property insertion order is not business data.
// Reject non-JSON values rather than silently dropping fields from the digest.
function canonical(value:unknown):string{
 if(value===null)return 'null';
 if(typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'){if(!Number.isFinite(value))throw Error('Número histórico inválido.');return JSON.stringify(value);}
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(typeof value==='object'){
  const proto=Object.getPrototypeOf(value);
  if(proto!==Object.prototype&&proto!==null)throw Error('Objeto histórico não canônico.');
  const entries=Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a<b?-1:a>b?1:0);
  if(entries.some(([,v])=>v===undefined))throw Error('Campo histórico indefinido.');
  return '{'+entries.map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 }
 throw Error('Valor histórico não serializável.');
}
const hash=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
const validId=(id:unknown)=>typeof id==='string'&&id.length>0&&id.length<=1500&&!id.includes('/');
export function planHistoricalBatch(
  rows:readonly HistoricalRow[], sourceRevision:string, checkpoint:HistoricalCheckpoint|null, limit=100
):HistoricalBatch{
 if(!/^\d+$/.test(sourceRevision)||!Number.isSafeInteger(limit)||limit<1||limit>400)
   throw Error('Revisão ou limite inválido.');
 if(checkpoint&&(checkpoint.version!==1||checkpoint.sourceRevision!==sourceRevision||
   (checkpoint.cursor!==null&&!validId(checkpoint.cursor))||
   !Number.isSafeInteger(checkpoint.processed)||checkpoint.processed<0||
   !/^[a-f0-9]{64}$/.test(checkpoint.digest)||!/^[a-f0-9]{64}$/.test(checkpoint.sourceDigest)))throw Error('Checkpoint incompatível com a origem.');
 const ids=new Set<string>();
 for(const row of rows){
   if(!row||!validId(row.id)||ids.has(row.id))throw Error('IDs históricos inválidos ou duplicados.');
   ids.add(row.id);
 }
 const ordered=[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const cursor=checkpoint?.cursor??null;
 if(cursor!==null&&!ids.has(cursor))throw Error('Cursor não existe na origem; revisão não é suficiente para garantir integridade.');
 // A revision label alone cannot prove the source was not silently changed.
 const sourceDigest=hash(ordered);
 if(checkpoint&&checkpoint.sourceDigest!==sourceDigest)throw Error('Snapshot histórico alterado desde o checkpoint.');
 const start=cursor===null?0:ordered.findIndex(row=>row.id===cursor)+1;
 if(checkpoint&&checkpoint.processed!==start)throw Error('Checkpoint divergente da posição do cursor.');
 const selected=ordered.slice(start,start+limit);
 const processed=start+selected.length;
 const next:HistoricalCheckpoint={version:1,sourceRevision,cursor:selected.at(-1)?.id??cursor,processed,digest:hash(ordered.slice(0,processed)),sourceDigest};
 if(checkpoint&&checkpoint.digest!==hash(ordered.slice(0,start)))throw Error('Prefixo histórico alterado desde o checkpoint.');
 return {rows:selected,next,complete:processed===ordered.length};
}
export function verifyHistoricalDestination(
  expected:readonly HistoricalRow[], actual:readonly HistoricalRow[]
){
 const target=new Map<string,HistoricalRow>();
 for(const row of actual){if(!row||!validId(row.id)||target.has(row.id))throw Error('Destino duplicado ou inválido.');target.set(row.id,row);}
 const missing:string[]=[],different:string[]=[];
 const expectedIds=new Set<string>();
 for(const row of expected){
   if(!row||!validId(row.id)||expectedIds.has(row.id))throw Error('Origem histórica duplicada ou inválida.');
   expectedIds.add(row.id);
   const existing=target.get(row.id);
   if(!existing)missing.push(row.id);
   else if(hash(existing)!==hash(row))different.push(row.id);
 }
 return {ok:missing.length===0&&different.length===0,missing,different};
}
