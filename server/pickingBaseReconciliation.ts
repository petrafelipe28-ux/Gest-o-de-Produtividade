import {positiveMaterials} from '../src/utils/materialQuantity';
import type {Lancamento} from '../src/types';

export type BaseRow={caixa:string;pedido:string;itens:unknown};
export type Identification={caixa:string;pedido?:string};
export type Outcome={kind:'confirmed';pedido:string;itens:number}|{kind:'missing'|'invalid'|'conflict'};
const boxCode=(x:unknown)=>typeof x==='string'?x.trim():typeof x==='number'&&Number.isSafeInteger(x)&&x>0?String(x):'';
const validBox=(x:string)=>/^\d{10}$/.test(x)&&!/^0+$/.test(x);
const validOrder=(x:string)=>/^\d{9}$/.test(x)&&!/^0+$/.test(x);
/** Administrative picking requires exact, unique caixa/pedido pairs. The scanner's
 * permissive alias lookup remains unchanged. Index is reused for the same snapshot. */
export class PickingBaseIndex{
  private source:readonly BaseRow[]|undefined;
  private boxes=new Map<string,BaseRow|null>();
  private orders=new Map<string,BaseRow|null>();
  private ensure(rows:readonly BaseRow[]){
    if(this.source===rows)return;
    this.boxes.clear();this.orders.clear();
    for(const row of rows){
      const caixa=boxCode(row.caixa),pedido=boxCode(row.pedido);
      if(caixa)this.boxes.set(caixa,this.boxes.has(caixa)?null:row);
      if(pedido)this.orders.set(pedido,this.orders.has(pedido)?null:row);
    }
    this.source=rows;
  }
  resolve(rows:readonly BaseRow[],input:Identification):Outcome{
    this.ensure(rows);
    const caixa=boxCode(input.caixa),pedido=boxCode(input.pedido);
    if(!validBox(caixa)||(pedido&&!validOrder(pedido)))return {kind:'invalid'};
    const box=this.boxes.get(caixa);
    if(box===null)return {kind:'conflict'};
    if(pedido&&this.orders.has(pedido)&&(!box||this.orders.get(pedido)!==box))return {kind:'conflict'};
    if(!box)return {kind:'missing'};
    const actual=boxCode(box.pedido);
    if(pedido&&pedido!==actual)return {kind:'conflict'};
    if(!validOrder(actual))return {kind:'invalid'};
    if(this.orders.get(actual)!==box)return {kind:'conflict'};
    const itens=positiveMaterials(box.itens);
    return itens===null?{kind:'invalid'}:{kind:'confirmed',pedido:actual,itens};
  }
}
export function planPickingCompletion(original:Lancamento,result:Outcome,duplicate:boolean,now:string):Lancamento|null{
  if(!original.pedidoPendente||original.itens!==0||original.loteConfirmacaoId||original.loteConfirmadoEm||duplicate||result.kind!=='confirmed')return null;
  if(original.pedido&&original.pedido!==result.pedido)return null;
  return {...original,pedido:result.pedido,itens:result.itens,pedidoPendente:false,
    observacoes:(original.observacoes?original.observacoes+' · ':'')+'Materiais confirmados na Base Geral (conciliação automática).',updatedAt:now};
}

/** A missing historical month cannot be used to certify a newly inserted
 * order. Require an exact locally identified order captured after every gap. */
export function pickingAllowedWithHistoryGap(missingMonths:readonly string[],day:string,captureDate:unknown):boolean{
 if(!missingMonths.length)return true;
 const latest=[...missingMonths].sort().at(-1)!;
 if(typeof captureDate!=='string')return false;
 const capture=captureDate.slice(0,10);
 const valid=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 return valid(day)&&valid(capture)&&capture<=day&&day.slice(0,7)>latest&&capture.slice(0,7)>latest;
}
