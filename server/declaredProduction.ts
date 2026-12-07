/** Production declared by the supervisor from 07.12 CONTROLE DE PICKING.
 * Report only, not canonical orders. Never use for scanning, SharePoint or stock.
 */
const rows = [{"colaborador":"Gabriel Borges","pedidos":62,"itens":463},{"colaborador":"Claudia Valeria","pedidos":92,"itens":434},{"colaborador":"Bruno Henrique","pedidos":50,"itens":378},{"colaborador":"Daiane Tereza","pedidos":50,"itens":312},{"colaborador":"Gustavo","pedidos":80,"itens":135},{"colaborador":"Lucas Conde","pedidos":58,"itens":142},{"colaborador":"Leonardo Rocha","pedidos":40,"itens":0},{"colaborador":"Eduardo","pedidos":39,"itens":0}];
export function declaredProduction(day: string) {
  if (day !== '2026-12-07') return undefined;
  return {data:day,fonte:'Controle de picking informado em 07/12/2026',totalPedidos:rows.reduce((sum,row)=>sum+row.pedidos,0),totalItens:rows.reduce((sum,row)=>sum+row.itens,0),colaboradores:rows.map(row=>({...row}))};
}
