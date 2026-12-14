import {createHash} from 'node:crypto';
import type {CaixaBase} from '../src/types';

const digest=(raw:string)=>createHash('sha256').update(raw).digest('hex');
export type CompactCaixasManifest={digest:string;status:string;count:number;parts:number;baseRevision:string;overlayRevision:string;baseCount:number;overlayCount:number;source:string};
type CompactPart={payload:string;checksum:string;count:number;index:number;snapshot:string};
const invalid=()=>Object.assign(Error('Cópia compacta incompleta ou divergente; nenhuma base parcial foi liberada.'),{code:'MIGRATION_COMPACT_INVALID',statusCode:503});
/** A verified preliminary copy is still not a handoff certificate. This reader
 * only reconstructs and verifies its contents; it never writes Redis/Firebase,
 * promotes a revision, invents a capture date, or merges a live delta. */
export async function recoverCompactCaixas(
 manifest:CompactCaixasManifest,
 readPart:(index:number)=>Promise<CompactPart>,
 expectedOverlayReceipts:number
){
 if(!manifest||!/^[a-f0-9]{64}$/.test(manifest.digest)||manifest.status!=='preliminary_verified'||manifest.source!=='redis_durable_plus_additive_overlay'||
  !manifest.baseRevision||!manifest.overlayRevision||![manifest.count,manifest.parts,manifest.baseCount,manifest.overlayCount,expectedOverlayReceipts].every(n=>Number.isSafeInteger(n)&&n>=0)||
  manifest.parts<1||manifest.parts>180||manifest.count<1||manifest.count>500000||manifest.baseCount+manifest.overlayCount!==manifest.count)throw invalid();
 const items:CaixaBase[]=[],codes=new Set<string>(),ids=new Set<string>(),proofs:Array<[number,string]>=[];
 let base=0,overlay=0,totalBytes=0,previousId:string|undefined;
 for(let index=0;index<manifest.parts;index++){
  const part=await readPart(index);
  if(!part||part.index!==index||part.snapshot!==manifest.digest||typeof part.payload!=='string'||!Number.isSafeInteger(part.count)||part.count<1||part.count>750||digest(part.payload)!==part.checksum||Buffer.byteLength(part.payload)>350000)throw invalid();
  totalBytes+=Buffer.byteLength(part.payload);if(totalBytes>64_000_000)throw invalid();
  const rows=JSON.parse(part.payload);
  if(!Array.isArray(rows)||rows.length!==part.count)throw invalid();
  for(const item of rows){
   const row=item?.row;
   if(!row||!['base','overlay'].includes(item.kind)||typeof row.id!=='string'||!row.id||typeof row.caixa!=='string'||!row.caixa.trim()||typeof row.pedido!=='string'||!row.pedido.trim()||
    !Number.isSafeInteger(row.itens)||row.itens<1||(row.data_captacao!=null&&(typeof row.data_captacao!=='string'||!Number.isFinite(Date.parse(row.data_captacao))))||
    ids.has(row.id)||codes.has(row.caixa.trim().toUpperCase())||previousId!==undefined&&previousId>=row.id)throw invalid();
   ids.add(row.id);codes.add(row.caixa.trim().toUpperCase());previousId=row.id;
   if(item.kind==='base')base++;else overlay++;
   items.push(row);
  }
  proofs.push([part.count,part.checksum]);
 }
 // Reproduce the original writer's complete root commitment. Individual part
 // checksums alone would not detect a substituted, reordered or omitted part.
 const root=digest(JSON.stringify({base:[manifest.baseRevision,String(manifest.baseCount)],overlay:[manifest.overlayRevision,String(manifest.overlayCount),manifest.baseRevision,String(expectedOverlayReceipts)],parts:proofs}));
 if(items.length!==manifest.count||base!==manifest.baseCount||overlay!==manifest.overlayCount||root!==manifest.digest)throw invalid();
 return {items,baseCount:base,overlayCount:overlay,digest:root,verified:true as const,authorityReady:false as const};
}

/** Counts only. Never interprets an absent item as a tombstone or updates data. */
export function inspectLegacyBoxEnvelopes(items:readonly CaixaBase[],entries:readonly [string,string][]){
 const byCode=new Map(items.map(row=>[row.caixa.trim().toUpperCase(),row]));
 const counts={missingItem:0,foundInCompact:0,coveredByNewerUpsert:0,missingFromCompact:0,olderOrUndated:0,invalidEnvelope:0};
 for(const [field,raw] of entries){
  let record:any;try{record=JSON.parse(raw);}catch{counts.invalidEnvelope++;continue;}
  if(!record||typeof record!=='object'||Array.isArray(record)){counts.invalidEnvelope++;continue;}
  if(Object.hasOwn(record,'item'))continue;
  counts.missingItem++;
  const code=String(record.code||'').trim().toUpperCase();
  if(!code||field.trim().toUpperCase()!==code||!Number.isFinite(Date.parse(record.at))){counts.invalidEnvelope++;continue;}
  const row=byCode.get(code);
  if(!row){counts.missingFromCompact++;continue;}
  counts.foundInCompact++;
  if(Number.isFinite(Date.parse(row.updatedAt||''))&&Date.parse(row.updatedAt!)>Date.parse(record.at))counts.coveredByNewerUpsert++;
  else counts.olderOrUndated++;
 }
 return counts;
}

export function compareLegacyDeletionProof(codes:readonly string[],historical:readonly CaixaBase[],deletedIds:readonly string[]){
 const removed=new Set(deletedIds),byCode=new Map(historical.map(row=>[row.caixa.trim().toUpperCase(),row]));
 let foundHistorically=0,provedRemoved=0;
 for(const code of codes){
  const row=byCode.get(code.trim().toUpperCase());if(row)foundHistorically++;
  if(removed.has(code)||row&&removed.has(row.id))provedRemoved++;
 }
 return {checked:codes.length,foundHistorically,provedRemoved,unresolved:codes.length-provedRemoved};
}
