import {createHash} from 'node:crypto';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export async function recoverPartitionedSnapshot(manifest:any,read:(index:number)=>Promise<any>,kind:'launches'|'boxes'){
 if(manifest?.version!==1||manifest.status!=='canonical_verified'||!/^[a-f0-9]{64}$/.test(manifest.digest)||!Number.isSafeInteger(manifest.parts)||manifest.parts<1||manifest.parts>200||!Number.isSafeInteger(manifest.count)||manifest.count<0)throw Error('Manifesto de lançamentos inválido.');
 const rows:any[]=[],ids=new Set<string>(),proofs:Array<[number,string]>=[];
 for(let i=0;i<manifest.parts;i++){
  const p=await read(i);
  if(p?.index!==i||p.snapshot!==manifest.digest||typeof p.payload!=='string'||Buffer.byteLength(p.payload)>350000||hash(p.payload)!==p.checksum||!Number.isSafeInteger(p.count)||p.count<0)throw Error('Parte de lançamentos inválida.');
  const data=JSON.parse(p.payload);if(!Array.isArray(data)||data.length!==p.count)throw Error('Contagem de lançamentos inválida.');
  for(const r of data){
   if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!r.caixa)throw Error('Registro incompleto na recuperação.');
   if(kind==='launches'&&(!r.separador_id||!Number.isFinite(Date.parse(r.data))||(r.pedidoPendente===true?r.itens!==0:!Number.isSafeInteger(r.itens)||r.itens<1)))throw Error('Lançamento incompleto na recuperação.');
   if(kind==='boxes'&&(!r.pedido||!Number.isSafeInteger(r.itens)||r.itens<1||(r.data_captacao!=null&&!Number.isFinite(Date.parse(r.data_captacao)))))throw Error('Caixa incompleta na recuperação.');
   ids.add(r.id);rows.push(r);
  }
  proofs.push([p.count,p.checksum]);
 }
 if(manifest.kind!==kind||rows.length!==manifest.count||hash(JSON.stringify({version:1,kind,sequence:manifest.sequence,revision:manifest.revision,parts:proofs}))!==manifest.digest)throw Error('Checksum integral de recuperação divergente.');
 if(kind==='boxes'&&new Set(rows.map(row=>row.caixa.trim().toUpperCase())).size!==rows.length)throw Error('Caixas duplicadas na cópia canônica.');
 return rows;
}
export const recoverLaunchSnapshot=(manifest:any,read:(index:number)=>Promise<any>)=>recoverPartitionedSnapshot(manifest,read,'launches');
export const recoverBoxesSnapshot=(manifest:any,read:(index:number)=>Promise<any>)=>recoverPartitionedSnapshot(manifest,read,'boxes');
export function applyLaunchChanges(rows:readonly any[],changes:readonly any[],from:number,to:number,revision:string){
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||to<from||changes.length!==to-from)throw Error('Histórico incremental incompleto.');
 const map=new Map(rows.map(row=>[row.id,row]));
 changes.forEach((change,i)=>{
  if(change.sequence!==from+i+1||!Array.isArray(change.items)||!Array.isArray(change.deletedIds))throw Error('Sequência de lançamentos incompleta.');
  if(new Set(change.items.map(row=>row?.id)).size!==change.items.length||new Set(change.deletedIds).size!==change.deletedIds.length)throw Error('IDs repetidos no diário.');
  for(const row of change.items){
   if(!row||typeof row.id!=='string'||!row.id||!row.caixa||!row.separador_id||!Number.isFinite(Date.parse(row.data))||(row.pedidoPendente===true?row.itens!==0:!row.pedido||!Number.isSafeInteger(row.itens)||row.itens<1)||change.deletedIds.includes(row.id))throw Error('Registro inválido no diário.');
   map.set(row.id,row);
  }
  if(change.deletedIds.some(id=>typeof id!=='string'||!id))throw Error('Exclusão inválida no diário.');
  for(const id of change.deletedIds)map.delete(id);
 });
 if(changes.length&&changes.at(-1).revision!==revision)throw Error('Revisão de lançamentos divergente.');
 return [...map.values()];
}

export function buildPartitionedSnapshot(rows:readonly any[],kind:'launches'|'boxes',sequence:number,revision:string){
 if(!Number.isSafeInteger(sequence)||sequence<0||!revision)throw Error('Checkpoint inválido.');
 const groups:any[][]=[];let pending:any[]=[],size=2;
 for(const row of [...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)){
  const bytes=Buffer.byteLength(JSON.stringify(row));if(bytes>100000)throw Error('Registro excede limite do snapshot.');
  if(pending.length>=750||size+bytes+1>340000){groups.push(pending);pending=[];size=2;}
  pending.push(row);size+=bytes+1;
 }
 if(pending.length||!groups.length)groups.push(pending);
 const raw=groups.map(g=>({payload:JSON.stringify(g),count:g.length}));
 const proofs=raw.map(p=>[p.count,hash(p.payload)]),digest=hash(JSON.stringify({version:1,kind,sequence,revision,parts:proofs}));
 const manifest={version:1,status:'canonical_verified',kind,digest,count:rows.length,parts:raw.length,sequence,revision};
 const parts=raw.map((p,index)=>({...p,index,snapshot:digest,checksum:hash(p.payload)}));return {manifest,parts};
}
