/** Read-only validation of the staged, preliminary immutable box archive.
 * Deliberately does not publish authority or bypass the operational write protocol.
 * The archive must NOT be used as live caixas_base without a separately audited cutover.
 */
import {createHash} from 'node:crypto';
export const STAGED_BOX_DIGEST='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
export const STAGED_BOX_COUNT=42143;
export const STAGED_BOX_PAGES=57;
const stable=(v:unknown):string=>JSON.stringify(v,(_k,x)=>
 x&&typeof x==='object'&&!Array.isArray(x)
  ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const hash=(v:unknown)=>createHash('sha256').update(stable(v)).digest('hex');
export interface StagedBoxReader {
 read(id:string):Promise<Record<string,unknown>|null>;
}
function record(v:unknown):v is Record<string,unknown>{
 return !!v&&typeof v==='object'&&!Array.isArray(v);
}
export async function verifyStagedBoxes(reader:StagedBoxReader):Promise<{
 sourceDigest:string;pageCount:number;rowCount:number;rows:Record<string,unknown>[];
 authorityReady:false;
}>{
 const manifest=await reader.read(STAGED_BOX_DIGEST+'_manifest');
 if(!record(manifest)||manifest.sourceDigest!==STAGED_BOX_DIGEST||
  manifest.status!=='staged_preliminary_not_authoritative'||
  manifest.rowCount!==STAGED_BOX_COUNT||manifest.pageCount!==STAGED_BOX_PAGES||
  manifest.baseCount!==41687||manifest.overlayCount!==456||
  !Array.isArray(manifest.pageHashes)||manifest.pageHashes.length!==STAGED_BOX_PAGES||
  manifest.pageHashes.some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x)))
  throw Error('FIRESTORE_STAGED_BOX_MANIFEST_INVALID');
 const expected=manifest.pageHashes as string[];
 const rows:Record<string,unknown>[]=[];
 const ids=new Set<string>(),codes=new Set<string>();
 for(let i=0;i<STAGED_BOX_PAGES;i++){
  const page=await reader.read(STAGED_BOX_DIGEST+'_'+String(i).padStart(3,'0'));
  if(!record(page)||page.sourceDigest!==STAGED_BOX_DIGEST||
   page.sha256!==expected[i]||!Array.isArray(page.rows)||
   page.rowCount!==page.rows.length||!Number.isSafeInteger(page.bytes)||
   page.bytes!==Buffer.byteLength(JSON.stringify(page.rows),'utf8')||
   page.bytes>450000||hash(page.rows)!==page.sha256)
   throw Error('FIRESTORE_STAGED_BOX_PAGE_INVALID_'+i);
  for(const row of page.rows){
   if(!record(row)||typeof row.id!=='string'||!row.id||
    typeof row.caixa!=='string'||!row.caixa.trim()||
    typeof row.pedido!=='string'||!row.pedido.trim()||
    !Number.isSafeInteger(row.itens)||Number(row.itens)<1)
    throw Error('FIRESTORE_STAGED_BOX_ROW_INVALID_'+i);
   const code=row.caixa.trim().toUpperCase();
   if(ids.has(row.id)||codes.has(code))throw Error('FIRESTORE_STAGED_BOX_DUPLICATE_'+i);
   ids.add(row.id);codes.add(code);rows.push(row);
  }
 }
 if(rows.length!==STAGED_BOX_COUNT)throw Error('FIRESTORE_STAGED_BOX_COUNT_INVALID');
 // Catch a manifest replacement during the long multi-page read.
 const again=await reader.read(STAGED_BOX_DIGEST+'_manifest');
 if(hash(again)!==hash(manifest))throw Error('FIRESTORE_STAGED_BOX_MANIFEST_CHANGED');
 return {sourceDigest:STAGED_BOX_DIGEST,pageCount:STAGED_BOX_PAGES,rowCount:rows.length,rows,authorityReady:false};
}
export function createFirestoreStagedBoxReader(db:any):StagedBoxReader{
 return {async read(id){
  const {doc,getDocFromServer}=await import('./firestoreBudget.ts');
  const snap=await getDocFromServer(doc(db,'_migration_caixas_immutable_pages',id));
  return snap.exists()?snap.data() as Record<string,unknown>:null;
 }};
}
