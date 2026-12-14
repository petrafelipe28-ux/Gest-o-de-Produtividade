import {createHash,randomUUID} from 'node:crypto';
import {doc} from './firestoreBudget';
import {firebasePrimaryTarget,currentMigrationCertificate} from './migrationAuthority';

export function launchIdentity(value:unknown){
 const clean=String(value||'').trim().toUpperCase().replace(/[\x00-\x1F\x7F]/g,'').trim();
 if(!clean||clean==='PED-000'||clean==='PED-')return '';
 const stripped=clean.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i,''),digits=stripped.replace(/\D/g,'');
 return digits?'digits:'+digits.replace(/^0+/,''):'prefix:'+stripped;
}
export function launchAliasKeys(row:any){return [...new Set([row.caixa,row.pedido].map(launchIdentity).filter(Boolean).map(v=>createHash('sha256').update(v).digest('hex')))];}
const clean=(v:any)=>JSON.parse(JSON.stringify(v));
const failure=(message:string,statusCode=503)=>Object.assign(Error(message),{statusCode});
/** Read stage only. All callbacks must finish their reads before applying writes. */
export async function prepareLaunchJournal(tx:any,db:any,items:any[],deletedIds:string[]=[]){
 if(!firebasePrimaryTarget())return null;
 currentMigrationCertificate();
 const revisionRef=doc(db,'config','lancamentos_recovery_revision'),snapshot=await tx.get(revisionRef),version=snapshot.data();
 if(!snapshot.exists()||!Number.isSafeInteger(version.sequence)||version.sequence<0||!version.snapshot)throw failure('Diário Firebase sem checkpoint validado.');
 const ids=[...new Set([...items.map(row=>row.id),...deletedIds])];
 if(ids.length!==items.length+deletedIds.length)throw failure('IDs repetidos na alteração de lançamentos.',400);
 const prior=new Map<string,any>();
 const previousRows=await Promise.all(ids.map(id=>tx.get(doc(db,'lancamentos',id))));
 previousRows.forEach((s:any,index:number)=>{if(s.exists())prior.set(ids[index],s.data());});
 const bucketIds=[...new Set([...items,...prior.values()].flatMap(launchAliasKeys).map(key=>key.slice(0,2)))].sort();
 const buckets=new Map<string,{ref:any;owners:Record<string,string>}>();
 const bucketSnapshots=await Promise.all(bucketIds.map(id=>tx.get(doc(db,'config','lancamentos_aliases_'+id))));
 for(const [index,id] of bucketIds.entries()){const ref=doc(db,'config','lancamentos_aliases_'+id),s=bucketSnapshots[index],data=s.data();
  if(s.exists()&&(data.version!==1||!data.owners||typeof data.owners!=='object'||Array.isArray(data.owners)))throw failure('Índice de duplicidade Firebase inválido.');
  buckets.set(id,{ref,owners:{...(data?.owners||{})}});
 }
 for(const [id,row] of prior)for(const key of launchAliasKeys(row)){
  const owners=buckets.get(key.slice(0,2))!.owners;
  if(owners[key]!==id)throw failure('Índice de duplicidade não corresponde ao lançamento original.');
  delete owners[key];
 }
 for(const row of items){
  if(typeof row.id!=='string'||!row.id||!row.caixa||!row.separador_id||!Number.isFinite(Date.parse(row.data))||
   (row.pedidoPendente===true?row.itens!==0:!Number.isSafeInteger(row.itens)||row.itens<1))throw failure('Lançamento inválido.',400);
  for(const key of launchAliasKeys(row)){
   const owners=buckets.get(key.slice(0,2))!.owners;
   if(owners[key]&&owners[key]!==row.id)throw failure('Caixa ou pedido já confirmado por outro lançamento.',409);
   owners[key]=row.id;
  }
 }
 const sequence=version.sequence+1,revision=sequence+':'+randomUUID();
 const change={sequence,revision,items:clean(items),deletedIds:[...deletedIds],at:new Date().toISOString()};
 if(Buffer.byteLength(JSON.stringify(change))>750000)throw failure('Lote muito grande para diário durável.',400);
 return {prior,revisionRef,version,sequence,revision,change,buckets};
}
/** Adds journal/index writes to the SAME transaction as the business records. */
export function applyLaunchJournal(tx:any,db:any,prepared:Awaited<ReturnType<typeof prepareLaunchJournal>>,extraWrites=0){
 if(!prepared)return;
 if(extraWrites+prepared.buckets.size+2>500)throw failure('Lote muito grande; divida a confirmação.',400);
 for(const {ref,owners} of prepared.buckets.values()){
  if(Buffer.byteLength(JSON.stringify(owners))>700000)throw failure('Índice de duplicidade atingiu o limite preventivo.');
  tx.set(ref,{version:1,owners});
 }
 tx.set(prepared.revisionRef,{...prepared.version,sequence:prepared.sequence,revision:prepared.revision});
 tx.set(doc(db,'lancamentos_changes',prepared.revision),prepared.change);
}
