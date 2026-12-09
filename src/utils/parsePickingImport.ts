export type PickingImportRow={caixa:string;pedido:string;name:string;day?:string};
export function normalizePickingDate(value:string):string|undefined{
 const raw=value.trim();
 const br=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
 const iso=br?br[3]+'-'+br[2]+'-'+br[1]:raw;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||Number(iso.slice(0,4))<1900)return;
 const timestamp=Date.parse(iso+'T00:00:00Z');
 if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==iso)return;
 return iso;
}
export function parsePickingImport(text:string,defaultDay?:string){
 const rows:PickingImportRow[]=[],errors:string[]=[],pending:{line:number;name:string;caixa:string;reason:string}[]=[];
 const boxes=new Map<string,PickingImportRow>(),orders=new Map<string,PickingImportRow>();
 let duplicates=0;
 if(text.length>300000)return {rows,errors:['Lista muito longa. Divida o arquivo.'],duplicates,pending};
 for(const [idx,line] of text.split(/\r?\n/).entries()){
  const raw=line.trim();if(!raw)continue;
  let cells:string[];
  if(raw.includes('|'))cells=raw.replace(/^\|/,'').replace(/\|$/,'').split('|');
  else if(line.includes('\t'))cells=line.split('\t');
  else if(raw.includes(';'))cells=raw.split(';');
  else if(raw.includes(','))cells=raw.split(',');
  else{
   const match=/^(\S+)\s+(\S+)\s+(.+?)(?:\s+(\d{1,4}[/-]\d{1,2}[/-]\d{1,4}))?$/.exec(raw);
   cells=match?[match[1],match[2],match[3],...(match[4]?[match[4]]:[])]:[raw];
  }
  cells=cells.map(x=>x.trim().replace(/^"|"$/g,'').trim());
  while(cells.length>4&&cells[cells.length-1]==='')cells.pop();
  if(cells.every(x=>x===''||/^:?-+:?$/.test(x)))continue;
  if(/^(caixa|n[uú]mero da caixa)$/i.test(cells[0]||'')&&/pedido/i.test(cells[1]||''))continue;
  const [caixa='',pedido='',name='',date='']=cells;
  if(cells.length!==3&&cells.length!==4){errors.push('Linha '+(idx+1)+': informe 3 ou 4 colunas (Caixa, Pedido, Colaborador, Data opcional).');continue;}
  if(!name||name.length>120||(caixa&&!/^\d{10}$/.test(caixa))||(pedido&&pedido!=='0'&&!/^\d{9}$/.test(pedido))){
   errors.push('Linha '+(idx+1)+': caixa (10 dígitos), pedido (9 dígitos) ou colaborador inválido.');continue;
  }
  const day=cells.length===4&&date?normalizePickingDate(date):defaultDay;
  if((cells.length===4&&date&&!day)||(day&&defaultDay&&day>defaultDay)){
   errors.push('Linha '+(idx+1)+': data inválida ou futura.');continue;
  }
  const missing=[!caixa?'caixa':'',!pedido||pedido==='0'?'pedido':'',cells.length===4&&!date?'data':''].filter(Boolean);
  if(missing.length){pending.push({line:idx+1,name,caixa,reason:'Sem '+missing.join(', ')});continue;}
  const n=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
  const row:PickingImportRow={caixa,pedido,name:n==='CONDE'?'LUCAS CONDE':n,...(day?{day}:{})};
  const before=boxes.get(caixa)||orders.get(pedido);
  if(before){if(before.caixa===caixa&&before.pedido===pedido&&before.name===row.name&&before.day===row.day)duplicates++;else errors.push('Linha '+(idx+1)+': caixa ou pedido em conflito (incluindo a data).');continue;}
  boxes.set(caixa,row);orders.set(pedido,row);rows.push(row);
 }
 if(rows.length+pending.length>2000)errors.push('Limite de 2.000 registros por operação; divida a lista.');
 return {rows,errors,duplicates,pending};
}
