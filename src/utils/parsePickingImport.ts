export type PickingImportRow={caixa:string;pedido:string;name:string;day:string;captureDay?:string};
export function parsePickingDate(value:string):string|null{
 const input=value.trim();
 const br=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input);
 const iso=br?br[3]+'-'+br[2]+'-'+br[1]:input;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||iso<'2000-01-01')return null;
 const ms=Date.parse(iso+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===iso?iso:null;
}
export function parsePickingImport(text:string,defaultDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),today=defaultDay){
 const rows:PickingImportRow[]=[],errors:string[]=[];
 const boxes=new Map<string,PickingImportRow>(),orders=new Map<string,PickingImportRow>();
 const variants=new Map<string,{row:PickingImportRow;lines:number[]}>();
 const blockingErrors:string[]=[];
 const signature=(r:PickingImportRow)=>JSON.stringify([r.caixa,r.pedido,r.name,r.day,r.captureDay??null]);
 const invalid=(message:string)=>{errors.push(message);blockingErrors.push(message);};
 let duplicates=0,skipped=0;
 if(text.length>300000){invalid('Lista muito longa. Divida o arquivo.');return {rows,eligibleRows:rows,conflicts:[] as Array<{row:PickingImportRow;lines:number[]}>,errors,blockingErrors,duplicates,skipped};}
 for(const [idx,line] of text.split(/\r?\n/).entries()){
  const raw=line.trim();if(!raw)continue;
  const spaced=/^(\d{10})\s+(\d{9}|0)\s+(.+?)(?:\s+(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}))?$/.exec(raw);
  const cells=(raw.includes('|')?raw.replace(/^\|/,'').replace(/\|$/,'').split('|'):line.includes('\t')?line.split('\t'):raw.includes(';')?raw.split(';'):raw.includes(',')?raw.split(','):spaced?[spaced[1],spaced[2],spaced[3],spaced[4]||'']:[raw]).map(x=>x.trim().replace(/^"|"$/g,''));
  while(cells.length>3&&cells[cells.length-1]==='')cells.pop();
  if(cells.every(x=>/^:?-+:?$/.test(x)))continue;
  if(/^(caixa|n[uú]mero da caixa)$/i.test(cells[0]||'')&&/pedido/i.test(cells[1]||''))continue;
  const [caixa,pedido,name,date]=cells;
  if(!caixa&&!pedido&&!date&&name){skipped++;continue;}
  if(cells.length<3||cells.length>4||!/^\d{10}$/.test(caixa||'')||!(/^\d{9}$/.test(pedido||'')&&!/^0+$/.test(pedido)||pedido==='0'||pedido==='')||!name||name.length>120){invalid('Linha '+(idx+1)+': informe caixa (10 dígitos), pedido (9 dígitos ou 0) e colaborador.');continue;}
  const day=parsePickingDate(date||defaultDay);
  if(!day||(today&&day>today)){invalid('Linha '+(idx+1)+': data inválida, ausente ou futura.');continue;}
  const n=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
  const row={caixa,pedido:pedido==='0'?'':pedido,name:n==='CONDE'?'LUCAS CONDE':n,day,...(date?{captureDay:day}:{})};
  const sig=signature(row),seen=variants.get(sig);
  if(seen){seen.lines.push(idx+1);duplicates++;continue;}
  variants.set(sig,{row,lines:[idx+1]});
  const before=boxes.get(caixa)||(row.pedido?orders.get(row.pedido):undefined);
  if(before){errors.push('Linha '+(idx+1)+': caixa, pedido, colaborador ou captação em conflito ('+row.caixa+' / '+(row.pedido||'sem pedido')+').');continue;}
  boxes.set(caixa,row);if(row.pedido)orders.set(row.pedido,row);rows.push(row);
 }
 // Count all distinct variants, including those omitted from the legacy summary.
 // Quarantine EVERY variant sharing an ambiguous box or order; never choose the first.
 const countsBox=new Map<string,number>(),countsOrder=new Map<string,number>();
 for(const {row} of variants.values()){countsBox.set(row.caixa,(countsBox.get(row.caixa)||0)+1);if(row.pedido)countsOrder.set(row.pedido,(countsOrder.get(row.pedido)||0)+1);}
 const conflicts=[...variants.values()].filter(({row})=>(countsBox.get(row.caixa)||0)>1||!!row.pedido&&(countsOrder.get(row.pedido)||0)>1);
 const quarantined=new Set(conflicts.map(({row})=>signature(row)));
 const eligibleRows=[...variants.values()].filter(({row})=>!quarantined.has(signature(row))).map(({row})=>row);
 if(variants.size>2000)invalid('Limite de 2.000 pedidos por operação; divida a lista.');
 return {rows,eligibleRows,conflicts,errors,blockingErrors,duplicates,skipped};
}
