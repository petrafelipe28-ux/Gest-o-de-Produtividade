import {createHash} from 'node:crypto';
// Deterministic historical reconciliation planner. Does not access production.
// Checkpoints are durable only when the caller persists the returned cursor
// atomically with a successful Firestore batch.
export type HistoricalRow={id:string;[key:string]:unknown};
export type HistoricalCheckpoint={version:1;sourceRevision:string;cursor:string|null;processed:number;digest:string;sourceDigest:string};
export type HistoricalBatch={rows:HistoricalRow[];next:HistoricalCheckpoint;complete:boolean};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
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
 const ordered=[...rows].sort((a,b)=>a.id.localeCompare(b.id,'en'));
 // A revision label alone cannot prove the source was not silently changed.
 const sourceDigest=hash(ordered);
 if(checkpoint&&checkpoint.sourceDigest!==sourceDigest)throw Error('Snapshot histórico alterado desde o checkpoint.');
 const cursor=checkpoint?.cursor??null;
 if(cursor!==null&&!ids.has(cursor))throw Error('Cursor não existe na origem; revisão não é suficiente para garantir integridade.');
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
 for(const row of expected){
   const existing=target.get(row.id);
   if(!existing)missing.push(row.id);
   else if(hash(existing)!==hash(row))different.push(row.id);
 }
 return {ok:missing.length===0&&different.length===0,missing,different};
}
