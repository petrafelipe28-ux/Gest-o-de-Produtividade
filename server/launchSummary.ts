import {confirmedMaterialCount} from '../src/utils/materialQuantity';
import { reportedMaterials } from '../src/utils/reportedMaterials';
import { declaredProduction } from './declaredProduction';
import { declaredPickingDay } from '../src/utils/declaredPicking0912';
import { pickingProductionAdjustments } from './pickingProductionAdjustments';
const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Counts canonical records in memory, never the browser's current page. */
export function summarizeLaunches(records: Array<{ data: string; itens?: number; pedido?: string; caixa?: string; pedidoPendente?: boolean; separador_nome?: string; pickingSemHorario?: boolean; dataCaptacao?: string }>, now = new Date()) {
  const today = format.format(now);
  let totalHoje = 0;
  let totalItensHoje = 0;
  const pedidos = new Set<string>();
  const rowsToday:typeof records=[];
  for (const record of records) {
    const date = new Date(record.data);
    if (!Number.isFinite(date.getTime()) || format.format(date) !== today) continue;
    totalHoje++;
    rowsToday.push(record);
    totalItensHoje += confirmedMaterialCount(record);
    const pedido = String(record.pedido || '').trim().toUpperCase();
    if (record.pedidoPendente && record.caixa) pedidos.add('PROVISORIO_CAIXA:'+record.caixa);
    else if (pedido) pedidos.add(pedido);
  }
  const totalItensConfirmadosHoje=totalItensHoje;
  const pedidosProvisoriosHoje=rowsToday.filter(row=>row.pedidoPendente).length;
  const materials=reportedMaterials(rowsToday);
  totalItensHoje+=materials.adjustment;
  const adjustments=today===declaredPickingDay?pickingProductionAdjustments(rowsToday):[];
  const additionalOrders=adjustments.reduce((sum,row)=>sum+row.pedidos,0);
  totalItensHoje+=adjustments.reduce((sum,row)=>sum+row.itens,0);
  const reported=declaredProduction(today);
  const reconciled=reported&&materials.details.filter(d=>d.day===today&&d.complete&&d.verified!==undefined&&d.verified+d.adjustment===d.reported).length===reported.colaboradores.length;
  return { data: today, total: records.length, totalHoje, totalProducaoHoje: totalHoje + additionalOrders, totalItensHoje, totalItensConfirmadosHoje, pedidosProvisoriosHoje, saldoItensInformadosHoje: totalItensHoje-totalItensConfirmadosHoje, totalPedidosHoje: pedidos.size + additionalOrders, atualizadoEm: now.toISOString(), producaoInformada: reconciled?undefined:reported };
}

