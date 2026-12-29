import {confirmedMaterialCount,productionOrderKey} from '../src/utils/materialQuantity';
import { reportedMaterials } from '../src/utils/reportedMaterials';
import { declaredPicking0712, declaredPickingDay } from '../src/utils/declaredPicking0912';
import { includesPickingProductionDay, pickingProductionAdjustments } from './pickingProductionAdjustments';
import { normalizePickingName } from '../src/utils/picking0712';
import { Lancamento, Separador, RankingItem, RankingSummary, ClassificacaoRanking } from '../src/types';

export function calculateRanking(
  lancamentos: Lancamento[],
  separadores: Separador[],
  options: {
    startDate?: string;
    endDate?: string;
    onlyActive?: boolean;
    periodoName?: string;
  } = {}
): RankingSummary {
  const { startDate, endDate, onlyActive = false, periodoName = 'Período Selecionado' } = options;

  // Filter lancamentos by date range if provided
  let filtered = lancamentos;
  if (startDate || endDate) {
    const start = startDate ? new Date(startDate).getTime() : 0;
    // Set end date to end of day if only date is passed
    const end = endDate ? new Date(endDate).getTime() : Infinity;
    
    filtered = lancamentos.filter(l => {
      const time = new Date(l.data).getTime();
      return time >= start && time <= end;
    });
  }

  // Filter separadores if onlyActive is true
  const relevantSeparadores = onlyActive 
    ? separadores.filter(s => s.ativo) 
    : separadores;
  if (onlyActive) {
    const activeIds = new Set(relevantSeparadores.map(s => s.id));
    // Apply the same population to rows, aggregates and scores. Unknown
    // operators cannot be assumed active and remain visible without the filter.
    filtered = filtered.filter(l => activeIds.has(l.separador_id));
  }

  // Group launches by separador_id
  const map = new Map<string, {
    separador: Separador;
    total_itens: number;
    pedidosSet: Set<string>;
    total_caixas: number;
    lancamentos_ids: string[];
    declaredOrders?: number;
    declaredItems?: number;
    declaredBoxes?: number;
  }>();

  // Initialize for all relevant separadores
  for (const sep of relevantSeparadores) {
    map.set(sep.id, {
      separador: sep,
      total_itens: 0,
      pedidosSet: new Set<string>(),
      total_caixas: 0,
      lancamentos_ids: []
    });
  }

  // Aggregate launches
  for (const l of filtered) {
    let entry = map.get(l.separador_id);
    if (!entry) {
      // Separador might not be in the initial relevant list (e.g. if inactive and onlyActive was false)
      const foundSep = separadores.find(s => s.id === l.separador_id) || {
        id: l.separador_id,
        nome: l.separador_nome,
        ativo: false,
        createdAt: l.data,
        updatedAt: l.data
      };
      entry = {
        separador: foundSep,
        total_itens: 0,
        pedidosSet: new Set<string>(),
        total_caixas: 0,
        lancamentos_ids: []
      };
      map.set(l.separador_id, entry);
    }

    entry.total_itens += confirmedMaterialCount(l);
    const pedido=productionOrderKey(l);
    if(pedido)entry.pedidosSet.add(pedido);
    entry.total_caixas += 1;
    entry.lancamentos_ids.push(l.id);
  }

  // Reported totals affect only metrics for the exact original cohort.
  const reportedByOperator=reportedMaterials(filtered);
  for(const detail of reportedByOperator.details){
    if(!detail.applied)continue;
    const entries=[...map.values()].filter(e=>normalizePickingName(e.separador.nome)===detail.name);
    if(entries.length===1)entries[0].total_itens+=detail.adjustment;
  }
  // Merge the same aggregate balance used by the daily summary before normalization.
  // Only match real registered collaborators; do not generate synthetic launch IDs.
  let declaredOrders=0,declaredBoxes=0;
  if(includesPickingProductionDay(startDate,endDate)){
    for(const detail of pickingProductionAdjustments(filtered)){
      const entries=[...map.values()].filter(e=>normalizePickingName(e.separador.nome)===detail.name);
      if(entries.length!==1)continue;
      const entry=entries[0];
      entry.declaredOrders=detail.pedidos;
      entry.declaredItems=detail.itens;
      entry.declaredBoxes=detail.caixas;
      entry.total_itens+=detail.itens;
      entry.total_caixas+=detail.caixas;
      declaredOrders+=detail.pedidos;
      declaredBoxes+=detail.caixas;
    }
  }
  // Compute base raw metrics for each separador
  const rawList = Array.from(map.values()).map(e => {
    const total_pedidos = e.pedidosSet.size + (e.declaredOrders||0);
    const itens_por_pedido = total_pedidos > 0 ? (e.total_itens / total_pedidos) : 0;
    return {
      separador_id: e.separador.id,
      separador_nome: e.separador.nome,
      ativo: e.separador.ativo,
      total_itens: e.total_itens,
      total_pedidos,
      total_caixas: e.total_caixas,
      itens_por_pedido,
      lancamentos_ids: e.lancamentos_ids,
      saldoInformado: e.declaredOrders||e.declaredItems||e.declaredBoxes ? {pedidos:e.declaredOrders||0,itens:e.declaredItems||0,caixas:e.declaredBoxes||0} : undefined
    };
  });

  // Calculate maximums in the period
  const maxItens = Math.max(...rawList.map(r => r.total_itens), 0);
  const maxPedidos = Math.max(...rawList.map(r => r.total_pedidos), 0);
  const maxItensPorPedido = Math.max(...rawList.map(r => r.itens_por_pedido), 0);

  // Normalize and calculate scores
  const rankedItems: RankingItem[] = rawList.map(r => {
    const itens_normalizados = maxItens > 0 ? (r.total_itens / maxItens) : 0;
    const pedidos_normalizados = maxPedidos > 0 ? (r.total_pedidos / maxPedidos) : 0;
    const itens_por_pedido_normalizados = maxItensPorPedido > 0 ? (r.itens_por_pedido / maxItensPorPedido) : 0;

    // Formula da planilha:
    // Score = (Itens normalizados * 0.5) + (Pedidos normalizados * 0.3) + (Itens por pedido normalizados * 0.2)
    const score = (itens_normalizados * 0.5) + (pedidos_normalizados * 0.3) + (itens_por_pedido_normalizados * 0.2);

    let classificacao: ClassificacaoRanking = 'Abaixo do Esperado';
    if (score >= 0.75) {
      classificacao = 'Alta Performance';
    } else if (score >= 0.50) {
      classificacao = 'Dentro do Esperado';
    }

    return {
      separador_id: r.separador_id,
      separador_nome: r.separador_nome,
      ativo: r.ativo,
      total_itens: r.total_itens,
      total_pedidos: r.total_pedidos,
      total_caixas: r.total_caixas,
      itens_por_pedido: Number(r.itens_por_pedido.toFixed(2)),
      itens_normalizados: Number(itens_normalizados.toFixed(4)),
      pedidos_normalizados: Number(pedidos_normalizados.toFixed(4)),
      itens_por_pedido_normalizados: Number(itens_por_pedido_normalizados.toFixed(4)),
      score: Number(score.toFixed(4)),
      classificacao,
      posicao: 1, // will be assigned after sort
      lancamentos_ids: r.lancamentos_ids,
      ...(r.saldoInformado ? {saldoInformado:r.saldoInformado} : {})
    };
  });

  // Sort descending by score, then total_itens, then total_pedidos
  rankedItems.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.total_itens !== a.total_itens) return b.total_itens - a.total_itens;
    return b.total_pedidos - a.total_pedidos;
  });

  // Assign positions
  rankedItems.forEach((item, index) => {
    item.posicao = index + 1;
  });

  const totalItens = rankedItems.reduce((acc, item) => acc + item.total_itens, 0);
  const totalPedidos = new Set(filtered.map(productionOrderKey).filter(Boolean)).size + declaredOrders;
  const totalCaixas = filtered.length + declaredBoxes;
  const totalItensConfirmados=filtered.reduce((n,row)=>n+confirmedMaterialCount(row),0);
  const pedidosProvisorios=filtered.filter(row=>row.pedidoPendente).length;

  return {
    periodo: periodoName,
    dataInicio: startDate || (filtered.length > 0 ? filtered[filtered.length - 1].data : new Date().toISOString()),
    dataFim: endDate || (filtered.length > 0 ? filtered[0].data : new Date().toISOString()),
    totalSeparadores: rankedItems.filter(i => i.total_caixas > 0 || i.total_pedidos > 0).length,
    totalItens,
    totalItensConfirmados,
    pedidosProvisorios,
    saldoItensInformados:totalItens-totalItensConfirmados,
    totalPedidos,
    totalCaixas,
    maxItens,
    maxPedidos,
    maxItensPorPedido: Number(maxItensPorPedido.toFixed(2)),
    items: rankedItems,
    ...((!startDate||Date.parse(startDate)<=Date.parse(declaredPickingDay+'T23:59:59.999-03:00'))&&(!endDate||Date.parse(endDate)>=Date.parse(declaredPickingDay+'T00:00:00-03:00'))?{pickingDeclarado:declaredPicking0712(lancamentos)}:{})
  };
}
