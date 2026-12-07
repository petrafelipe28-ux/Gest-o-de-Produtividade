export type PickingImportRow={caixa:string;pedido:string;name:string};
export function parsePickingImport(text:string){
 const rows:PickingImportRow[]=[],errors:string[]=[];
 const boxes=new Map<string,PickingImportRow>(),orders=new Map<string,PickingImportRow>();
 let duplicates=0;
 if(text.length>300000)return {rows,errors:['Lista muito longa. Divida o arquivo.'],duplicates};
 for(const [idx,line] of text.split(/\r?\n/).entries()){
  const raw=line.trim();if(!raw)continue;
  const cells=(raw.includes('|')?raw.replace(/^\|/,'').replace(/\|$/,'').split('|'):raw.includes('\t')?raw.split('\t'):raw.includes(';')?raw.split(';'):raw.split(',')).map(x=>x.trim().replace(/^"|"$/g,''));
  while(cells.length&&cells[cells.length-1]==='')cells.pop();
  if(cells.every(x=>/^:?-+:?$/.test(x)))continue;
  if(/^(caixa|n[uú]mero da caixa)$/i.test(cells[0]||'')&&/pedido/i.test(cells[1]||''))continue;
  const [caixa,pedido,name]=cells;
  if(cells.length!==3||!/^\d{10}$/.test(caixa||'')||!/^\d{9}$/.test(pedido||'')||!name||name.length>120){errors.push('Linha '+(idx+1)+': informe caixa (10 dígitos), pedido (9 dígitos) e colaborador.');continue;}
  const n=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
  const row={caixa,pedido,name:n==='CONDE'?'LUCAS CONDE':n};
  const before=boxes.get(caixa)||orders.get(pedido);
  if(before){if(before.caixa===caixa&&before.pedido===pedido&&before.name===row.name)duplicates++;else errors.push('Linha '+(idx+1)+': caixa ou pedido em conflito.');continue;}
  boxes.set(caixa,row);orders.set(pedido,row);rows.push(row);
 }
 if(rows.length>2000)errors.push('Limite de 2.000 pedidos por operação; divida a lista.');
 return {rows,errors,duplicates};
}
