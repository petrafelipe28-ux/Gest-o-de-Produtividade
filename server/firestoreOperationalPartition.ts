/** Deterministic immutable page layout for a future manifest-based Firestore adapter.
 * No production adapter uses these pages until atomic manifest publishing is implemented. */
export const OPERATIONAL_PAGE_MAX_BYTES = 450_000;
export const OPERATIONAL_MAX_PAGES = 350;
export interface OperationalPage { index:number; rows:Record<string,unknown>[]; bytes:number }
function jsonBytes(value:unknown):number {
 let encoded:string|undefined;
 try {encoded=JSON.stringify(value);} catch {throw Error('FIRESTORE_OPERATIONAL_INVALID_WRITE');}
 if(typeof encoded!=='string')throw Error('FIRESTORE_OPERATIONAL_INVALID_WRITE');
 return Buffer.byteLength(encoded,'utf8');
}
export function planOperationalPages(rows:unknown[], maxBytes=OPERATIONAL_PAGE_MAX_BYTES):OperationalPage[]{
 if(!Array.isArray(rows)||!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>OPERATIONAL_PAGE_MAX_BYTES)
  throw Error('FIRESTORE_OPERATIONAL_INVALID_PARTITION');
 const pages:OperationalPage[]=[];
 let current:Record<string,unknown>[]=[];
 let bytes=2; // JSON array brackets
 const flush=()=>{if(current.length){pages.push({index:pages.length,rows:current,bytes});current=[];bytes=2;}};
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row))throw Error('FIRESTORE_OPERATIONAL_CORRUPT');
  const size=jsonBytes(row);
  if(size+2>maxBytes)throw Error('FIRESTORE_OPERATIONAL_ROW_TOO_LARGE');
  if(current.length&&bytes+size+1>maxBytes)flush();
  if(pages.length>=OPERATIONAL_MAX_PAGES)throw Error('FIRESTORE_OPERATIONAL_TOO_MANY_PAGES');
  current.push(row as Record<string,unknown>);bytes+=size+(current.length>1?1:0);
 }
 flush();
 return pages;
}
export function verifyOperationalPages(pages:OperationalPage[], expectedRows:number):Record<string,unknown>[]{
 if(!Array.isArray(pages)||pages.length>OPERATIONAL_MAX_PAGES||!Number.isSafeInteger(expectedRows)||expectedRows<0)
  throw Error('FIRESTORE_OPERATIONAL_CORRUPT_PARTITION');
 const rows:Record<string,unknown>[]=[];
 for(let i=0;i<pages.length;i++){
  const page=pages[i];
  if(!page||page.index!==i||!Array.isArray(page.rows)||!page.rows.length||
    page.rows.some(row=>!row||typeof row!=='object'||Array.isArray(row))||
    jsonBytes(page.rows)!==page.bytes||page.bytes>OPERATIONAL_PAGE_MAX_BYTES)
   throw Error('FIRESTORE_OPERATIONAL_CORRUPT_PARTITION');
  rows.push(...page.rows);
 }
 if(rows.length!==expectedRows)throw Error('FIRESTORE_OPERATIONAL_CORRUPT_PARTITION');
 return rows;
}
