/** A material count is a measured positive integer, never a default of one. */
export function positiveMaterials(value:unknown):number|null{
  if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+$/.test(value.trim())))return null;
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>0?n:null;
}
export function requirePositiveMaterials(value:unknown):number{
  const n=positiveMaterials(value);
  if(n===null)throw new Error('Quantidade de materiais ausente ou inválida; confira a Base Geral.');
  return n;
}
export function confirmedMaterialCount(row:{itens?:unknown;pedidoPendente?:boolean}):number{
  return row.pedidoPendente?0:positiveMaterials(row.itens)??0;
}

/** Same identity for ranking and summary, without counting an empty order. */
export function productionOrderKey(row:{pedido?:string;caixa?:string;pedidoPendente?:boolean}):string|null{
  const caixa=String(row.caixa||'').trim().toUpperCase();
  if(row.pedidoPendente&&caixa)return 'PROVISORIO_CAIXA:'+caixa;
  return String(row.pedido||'').trim().toUpperCase()||null;
}
