/** Latest reported picking totals, deduplicated. Shown separately only until reconciliation. */
import { picking0712Groups, picking0712Day } from '../src/utils/picking0712';
export function declaredProduction(day: string) {
  if (day !== picking0712Day) return undefined;
  const rows=picking0712Groups.map(g=>({colaborador:g.name,pedidos:g.records.length,itens:g.total}));
  return {data:day,fonte:'Controle de picking informado em 07/12/2026 (duas repetições exatas removidas)',totalPedidos:rows.reduce((sum,row)=>sum+row.pedidos,0),totalItens:rows.reduce((sum,row)=>sum+row.itens,0),colaboradores:rows};
}
