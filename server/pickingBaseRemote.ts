import {positiveMaterials} from '../src/utils/materialQuantity';
import type {BaseRow,Identification,Outcome} from './pickingBaseReconciliation';
export type RemoteOutcome=Outcome|{kind:'unavailable'};
type RemoteRow=BaseRow&{id:string};
const code=(x:unknown)=>typeof x==='string'?x.trim():typeof x==='number'&&Number.isSafeInteger(x)&&x>0?String(x):'';
export type PickingRemoteSource={revision:()=>Promise<string>;lookup:(field:'caixa'|'pedido',value:string)=>Promise<RemoteRow[]>};
/** Never use a permissive scanner alias or unverified per-code Redis cache
 * as proof. Two exact queries, same document and stable authoritative revision. */
export async function lookupPickingRemote(input:Identification,source:PickingRemoteSource):Promise<RemoteOutcome>{
 const caixa=code(input.caixa),pedido=code(input.pedido);
 if(!/^\d{10}$/.test(caixa)||/^0+$/.test(caixa)||(pedido&&(!/^\d{9}$/.test(pedido)||/^0+$/.test(pedido))))return {kind:'invalid'};
 const boxes=await source.lookup('caixa',caixa);
 if(boxes.length>1)return {kind:'conflict'};
 if(!boxes.length){
  if(!pedido)return {kind:'missing'};
  const orders=await source.lookup('pedido',pedido);
  return orders.length?{kind:'conflict'}:{kind:'missing'};
 }
 const box=boxes[0],actual=code(box.pedido);
 if(code(box.caixa)!==caixa||pedido&&actual!==pedido)return {kind:'conflict'};
 if(!/^\d{9}$/.test(actual)||/^0+$/.test(actual))return {kind:'invalid'};
 const orders=await source.lookup('pedido',actual);
 if(orders.length!==1||orders[0].id!==box.id||code(orders[0].caixa)!==caixa||code(orders[0].pedido)!==actual)return {kind:'conflict'};
 const itens=positiveMaterials(box.itens);
 if(itens===null)return {kind:'invalid'};
 if(positiveMaterials(orders[0].itens)!==itens)return {kind:'conflict'};
 return {kind:'confirmed',pedido:actual,itens};
}
export const pickingRemoteKey=(input:Identification)=>JSON.stringify([input.caixa,input.pedido||'']);
/** Bounded concurrency, no writes, no negative result on outage or concurrent revision.
 * The caller rechecks its local version before using any result. */
export async function resolvePickingMissing(rows:readonly Identification[],source:PickingRemoteSource):Promise<Map<string,RemoteOutcome>>{
 if(rows.length>32)throw Error('Limite de consulta de picking excedido.');
 const results=new Map<string,RemoteOutcome>();
 if(!rows.length)return results;
 const unavailable=()=>new Map<string,RemoteOutcome>(rows.map(row=>[pickingRemoteKey(row),{kind:'unavailable'}]));
 try{
  const before=await source.revision();
  if(!before)return unavailable();
  for(let i=0;i<rows.length;i+=4){
   const group=rows.slice(i,i+4);
   const found=await Promise.allSettled(group.map(row=>lookupPickingRemote(row,source)));
   if(found.some(x=>x.status==='rejected'))return unavailable();
   group.forEach((row,j)=>{const result=found[j];if(result.status==='fulfilled')results.set(pickingRemoteKey(row),result.value);});
  }
  if(before!==await source.revision())return unavailable();
  return results;
 }catch{return unavailable();}
}
export function selectPickingOutcome(local:Outcome,remote:RemoteOutcome|undefined,unchanged:boolean):RemoteOutcome{
 return local.kind!=='missing'?local:!unchanged?{kind:'unavailable'}:remote??local;
}

/** The preview accepts the same exact IDs as the import. No coerced numbers or aliases. */
export function parsePickingBaseCheck(input:unknown):Identification[]{
 const bad=()=>Object.assign(Error('Informe de 1 a 32 caixas/pedidos válidos.'),{statusCode:400});
 if(!Array.isArray(input)||input.length<1||input.length>32)throw bad();
 return input.map(row=>{
  if(!row||typeof row.caixa!=='string'||!/^\d{10}$/.test(row.caixa)||/^0+$/.test(row.caixa)||typeof row.pedido!=='string'||(row.pedido&&(!/^\d{9}$/.test(row.pedido)||/^0+$/.test(row.pedido))))throw bad();
  return {caixa:row.caixa,pedido:row.pedido};
 });
}

/** A retry budget only for automatic remote misses. Explicit operator checks
 * are independent; local confirmations are never delayed by this budget. */
export class PickingAutomaticLookupCooldown{
 private checked=new Map<string,number>();
 eligible(row:Identification,now:number){return (this.checked.get(pickingRemoteKey(row))||0)<=now;}
 record(row:Identification,result:RemoteOutcome|undefined,now:number){
  const delay=result?.kind==='confirmed'?60_000:result?.kind==='unavailable'||!result?60_000:6*60*60_000;
  this.checked.set(pickingRemoteKey(row),now+delay);
 }
 prune(pending:readonly Identification[]){
  const active=new Set(pending.map(pickingRemoteKey));
  for(const key of this.checked.keys())if(!active.has(key))this.checked.delete(key);
 }
}
