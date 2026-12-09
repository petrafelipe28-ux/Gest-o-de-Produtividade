// Totals explicitly declared in the user's 07/12/2026 picking report received 09/12.
// This is a separate cohort, not a replacement for the day's canonical history.
export const declaredPickingDay='2026-12-09';
export const declaredPickingCaptureDay='2026-12-07';
export const declaredPickingRows=[
 {name:'CLAUDIA VALERIA',pedidos:101,itens:818},
 {name:'GUSTAVO',pedidos:80,itens:682},
 {name:'LUCAS CONDE',pedidos:79,itens:543},
 {name:'BRUNO HENRIQUE',pedidos:80,itens:480},
 {name:'EDUARDO',pedidos:40,itens:221},
 {name:'DAIANE TEREZA',pedidos:20,itens:144},
 {name:'GABRIEL BORGES',pedidos:40,itens:0}
];
// Latest aggregate control supplied on 09/12. Keep the original 440/2888
// control above for historical comparison; these are not quantities per box.
export const currentPickingRows=[
 {name:'CLAUDIA VALERIA',pedidos:120,itens:1080},
 {name:'GUSTAVO',pedidos:90,itens:859},
 {name:'LUCAS CONDE',pedidos:79,itens:543},
 {name:'BRUNO HENRIQUE',pedidos:80,itens:480},
 {name:'GABRIEL BORGES',pedidos:50,itens:435},
 {name:'EDUARDO',pedidos:50,itens:398},
 {name:'DAIANE TEREZA',pedidos:39,itens:382},
 {name:'GABRIEL SOUZA',pedidos:10,itens:179}
];
export const borgesBoxes=['1669092518','1669094146','1669094138','1669094103','1669094081','1669094057','1669094014','1669093972','1669093948','1669093891','1669093867','1669093832','1669093808','1669093760','1669093727','1669093670','1669093638','1669093590','1669093549','1669093506','1669093468','1669093409','1669093336','1669093298','1669093247','1669093182','1669093131','1669093085','1669093050','1669092992','1669092950','1669092925','1669092879','1669092852','1669092801','1669092771','1669092704','1669092658','1669092607','1669092542'];
const format=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const normalize=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
type Row={caixa:string;pedido:string;data:string;separador_nome:string;itens:number;pedidoPendente?:boolean};
export function declaredPicking0712(records:readonly Row[]){
 const wanted=new Set(borgesBoxes),matches=new Map<string,Row[]>();
 for(const row of records){
  if(!wanted.has(row.caixa)||!Number.isFinite(Date.parse(row.data))||format.format(new Date(row.data))!==declaredPickingDay||normalize(row.separador_nome)!=='GABRIEL BORGES')continue;
  const group=matches.get(row.caixa)||[];group.push(row);matches.set(row.caixa,group);
 }
 const orders=new Map<string,number>();
 for(const group of matches.values())if(group.length===1&&/^\d{9}$/.test(group[0].pedido)&&!/^0+$/.test(group[0].pedido))orders.set(group[0].pedido,(orders.get(group[0].pedido)||0)+1);
 let confirmed=0,identified=0,materials=0;
 for(const group of matches.values()){
  if(group.length!==1)continue;
  const row=group[0];
  if(!/^\d{9}$/.test(row.pedido)||orders.get(row.pedido)!==1)continue;
  identified++;
  if(row.pedidoPendente||!Number.isSafeInteger(row.itens)||row.itens<=0)continue;
  confirmed++;materials+=row.itens;
 }
 const rows=declaredPickingRows.map(row=>({...row,itens:row.name==='GABRIEL BORGES'?materials:row.itens}));
 return {rows,totalPedidos:440,originalMaterials:2888,totalMaterials:2888+materials,confirmed,identified,pending:40-confirmed};
}

// One explicitly scoped correction for the mistaken 09/12 import. Never moves real scans or unrelated boxes.
export function isBorgesDateCorrection(old:Row & {pickingSemHorario?:boolean;loteConfirmacaoId?:string;loteConfirmadoEm?:string}, nextData:string):boolean{
 return borgesBoxes.includes(old.caixa)&&normalize(old.separador_nome)==='GABRIEL BORGES'&&old.pickingSemHorario===true&&old.pedidoPendente===true&&old.pedido===''&&old.itens===0&&!old.loteConfirmacaoId&&!old.loteConfirmadoEm&&old.data==='2026-12-09T03:00:00.000Z'&&nextData==='2026-12-07T03:00:00.000Z';
}

// Explicit correction of this import's production day; not a generic historical move.
type PickingRow=Row & {pickingSemHorario?:boolean;loteConfirmacaoId?:string;loteConfirmadoEm?:string;createdAt?:string;dataCaptacao?:string};
export function isPickingProductionDateCorrection(old:PickingRow,nextData:string,capture?:string):boolean{
 if(old.pickingSemHorario!==true||old.loteConfirmacaoId||old.loteConfirmadoEm||old.data!=='2026-12-07T03:00:00.000Z'||nextData!=='2026-12-09T03:00:00.000Z')return false;
 if(old.dataCaptacao&&old.dataCaptacao!=='2026-12-07')return false;
 const isBorges=borgesBoxes.includes(old.caixa)&&normalize(old.separador_nome)==='GABRIEL BORGES'&&old.pedidoPendente===true&&old.itens===0;
 return isBorges||(capture==='2026-12-07'&&/^\d{9}$/.test(old.pedido)&&!/^0+$/.test(old.pedido)&&typeof old.createdAt==='string'&&Number.isFinite(Date.parse(old.createdAt))&&format.format(new Date(old.createdAt))==='2026-12-09');
}

