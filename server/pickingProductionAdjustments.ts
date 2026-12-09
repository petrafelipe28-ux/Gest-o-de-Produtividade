import { borgesBoxes, currentPickingRows, declaredPickingDay, declaredPickingCaptureDay } from '../src/utils/declaredPicking0912';
import { normalizePickingName } from '../src/utils/picking0712';

type RecordRow={data:string;itens?:number;pedido?:string;caixa?:string;pedidoPendente?:boolean;separador_nome?:string;pickingSemHorario?:boolean;dataCaptacao?:string};
const start=Date.parse(declaredPickingDay+'T00:00:00-03:00');
const end=Date.parse(declaredPickingDay+'T23:59:59.999-03:00');
const borges=new Set(borgesBoxes);
export function includesPickingProductionDay(startDate?:string,endDate?:string){
  return (!startDate||Date.parse(startDate)<=start)&&(!endDate||Date.parse(endDate)>=start);
}
export function isPickingProductionDay(data:string){
  const time=Date.parse(data);return time>=start&&time<=end;
}
/** Aggregate balance only: never creates fake orders, boxes, IDs or scan times.
 * Borges also has an exact legacy box list. All operators use the administrative marker
 * and capture date (including legacy imports without capture metadata).
 */
export function pickingProductionAdjustments(records:readonly RecordRow[]){
  const byName=new Map<string,RecordRow[]>();
  for(const row of records){
    if(!isPickingProductionDay(row.data))continue;
    const name=normalizePickingName(row.separador_nome||'');
    const eligible=(name==='GABRIEL BORGES'&&borges.has(row.caixa||''))||
      (row.pickingSemHorario===true&&(!row.dataCaptacao||row.dataCaptacao===declaredPickingCaptureDay));
    if(!eligible)continue;
    const group=byName.get(name)||[];group.push(row);byName.set(name,group);
  }
  return currentPickingRows.map(declared=>{
    const orders=new Set<string>(),boxes=new Set<string>();
    let items=0;
    for(const row of byName.get(declared.name)||[]){
      const pedido=String(row.pedido||'').trim().toUpperCase();
      if(row.pedidoPendente&&row.caixa)orders.add('PROVISORIO_CAIXA:'+row.caixa);
      else if(pedido)orders.add(pedido);
      if(row.caixa)boxes.add(row.caixa);
      const qty=Number(row.itens);
      if(!row.pedidoPendente&&Number.isFinite(qty)&&qty>=0)items+=qty;
    }
    // Claudia's one unidentified order has no known box.
    const reportedBoxes=declared.pedidos-(declared.name==='CLAUDIA VALERIA'?1:0);
    return {name:declared.name,pedidos:Math.max(0,declared.pedidos-orders.size),itens:Math.max(0,declared.itens-items),caixas:Math.max(0,reportedBoxes-boxes.size)};
  });
}

