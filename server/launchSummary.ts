import { reportedMaterials } from '../src/utils/reportedMaterials';
import { declaredProduction } from './declaredProduction';
import { borgesBoxes, declaredPickingRows, declaredPickingDay, declaredPickingCaptureDay } from '../src/utils/declaredPicking0912';
import { normalizePickingName } from '../src/utils/picking0712';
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
    const itens = Number(record.itens);
    if (Number.isFinite(itens) && itens >= 0) totalItensHoje += itens;
    const pedido = String(record.pedido || '').trim().toUpperCase();
    if (record.pedidoPendente && record.caixa) pedidos.add('PROVISORIO_CAIXA:'+record.caixa);
    else if (pedido) pedidos.add(pedido);
  }
  const materials=reportedMaterials(rowsToday);
  totalItensHoje+=materials.adjustment;
  // On the explicitly declared production day, include only the missing balance.
  // Administrative picking with this capture date (or older imports without
  // capture metadata) is overlap; genuine scans and other capture dates stay additive.
  // Borges is matched by his exact list, not by operator alone.
  let additionalOrders = 0;
  if (today === declaredPickingDay) {
    const borges = new Set(borgesBoxes);
    for (const declared of declaredPickingRows) {
      const overlap = rowsToday.filter(record =>
        normalizePickingName(record.separador_nome || '') === declared.name &&
        (declared.name === 'GABRIEL BORGES'
          ? borges.has(record.caixa || '')
          : record.pickingSemHorario === true &&
            (!record.dataCaptacao || record.dataCaptacao === declaredPickingCaptureDay))
      );
      const existing = new Set<string>();
      let existingItems = 0;
      for (const record of overlap) {
        const pedido = String(record.pedido || '').trim().toUpperCase();
        if (record.pedidoPendente && record.caixa) existing.add('PROVISORIO_CAIXA:' + record.caixa);
        else if (pedido) existing.add(pedido);
        const itens = Number(record.itens);
        if (Number.isFinite(itens) && itens >= 0) existingItems += itens;
      }
      additionalOrders += Math.max(0, declared.pedidos - existing.size);
      // Borges's verified materials are already present in the canonical sum.
      totalItensHoje += Math.max(0, declared.itens - existingItems);
    }
  }
  const reported=declaredProduction(today);
  const reconciled=reported&&materials.details.filter(d=>d.day===today&&d.complete&&d.verified!==undefined&&d.verified+d.adjustment===d.reported).length===reported.colaboradores.length;
  return { data: today, total: records.length, totalHoje, totalItensHoje, totalPedidosHoje: pedidos.size + additionalOrders, atualizadoEm: now.toISOString(), producaoInformada: reconciled?undefined:reported };
}
