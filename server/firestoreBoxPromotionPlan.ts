/** Pure preflight for promoting a verified reconciled box candidate.
 * Planning only: does not stage pages or publish operational authority.
 */
import {createHash} from 'node:crypto';
import {planOperationalPages,OPERATIONAL_MAX_PAGES} from './firestoreOperationalPartition.ts';

const stable=(value:unknown):string=>JSON.stringify(value,(_key,item)=>
 item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const sha256=(value:unknown)=>createHash('sha256').update(stable(value)).digest('hex');

export interface ReconciledBoxSource {
 sourceDigest:string;candidateDigest:string;baseRevision:string;overlayRevision:string;
 overlayReceipts:number;boxCount:number;pageHashes:string[];
}
export function planReconciledBoxPromotion(
 source:ReconciledBoxSource,candidatePages:readonly (readonly Record<string,unknown>[])[]
){
 if(!source||!/^[a-f0-9]{64}$/.test(source.sourceDigest)||
  !/^[a-f0-9]{64}$/.test(source.candidateDigest)||
  !source.baseRevision||!source.overlayRevision||
  !Number.isSafeInteger(source.overlayReceipts)||source.overlayReceipts<0||
  !Number.isSafeInteger(source.boxCount)||source.boxCount<1||
  !Array.isArray(source.pageHashes)||source.pageHashes.length===0||
  source.pageHashes.length!==candidatePages.length||candidatePages.length>OPERATIONAL_MAX_PAGES)
  throw Error('FIRESTORE_BOX_PROMOTION_SOURCE_INVALID');
 const rows:Record<string,unknown>[]=[];
 const ids=new Set<string>(),codes=new Set<string>();
 for(let i=0;i<candidatePages.length;i++){
  const page=candidatePages[i];
  if(!Array.isArray(page)||!page.length||sha256(page)!==source.pageHashes[i])
   throw Error('FIRESTORE_BOX_PROMOTION_PAGE_CORRUPT');
  for(const row of page){
   if(!row||typeof row!=='object'||Array.isArray(row)||
    typeof row.id!=='string'||!row.id||
    typeof row.caixa!=='string'||!row.caixa.trim()||
    typeof row.pedido!=='string'||!row.pedido.trim()||
    !Number.isSafeInteger(row.itens)||(row.itens as number)<1)
    throw Error('FIRESTORE_BOX_PROMOTION_ROW_INVALID');
   const code=row.caixa.trim().toUpperCase();
   if(ids.has(row.id)||codes.has(code))throw Error('FIRESTORE_BOX_PROMOTION_DUPLICATE');
   ids.add(row.id);codes.add(code);rows.push(row);
  }
 }
 if(rows.length!==source.boxCount)throw Error('FIRESTORE_BOX_PROMOTION_COUNT_MISMATCH');
 rows.sort((a,b)=>(a.id as string).localeCompare(b.id as string));
 const digest=sha256({source:source.sourceDigest,baseRevision:source.baseRevision,
  overlayRevision:source.overlayRevision,overlayReceipts:source.overlayReceipts,
  boxes:sha256(rows)});
 if(digest!==source.candidateDigest)throw Error('FIRESTORE_BOX_PROMOTION_DIGEST_MISMATCH');
 const operationalPages=planOperationalPages(rows);
 return {boxCount:rows.length,sourcePages:candidatePages.length,
  operationalPages:operationalPages.length,operationalBytes:operationalPages.reduce((n,p)=>n+p.bytes,0),
  candidateDigest:digest,rows,operationalPageHashes:operationalPages.map(p=>sha256(p.rows))};
}
