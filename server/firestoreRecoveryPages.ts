/** Strict bounded recovery: failed or truncated pages never become empty/complete data. */
export async function recoverFirestorePages<T extends {id:string}>(
 readPage:(after:T|undefined,limit:number)=>Promise<readonly T[]>,
 options:{pageSize:number,maxPages:number,maximumRows?:number}
):Promise<T[]> {
 const {pageSize,maxPages,maximumRows}=options;
 if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000||!Number.isSafeInteger(maxPages)||maxPages<1||
   (maximumRows!==undefined&&(!Number.isSafeInteger(maximumRows)||maximumRows<1)))throw Error('Limites de recuperação inválidos.');
 const rows:T[]=[],seen=new Set<string>();
 let after:T|undefined;
 for(let n=0;n<maxPages;n++){
  const remaining=maximumRows===undefined?pageSize:Math.min(pageSize,maximumRows-rows.length);
  const page=await readPage(after,remaining);
  if(!Array.isArray(page)||page.length>remaining)throw Error('Página de recuperação inválida.');
  for(const item of page){
   if(!item||typeof item.id!=='string'||!item.id||seen.has(item.id))throw Error('Cursor ou ID duplicado na recuperação.');
   seen.add(item.id);rows.push(item);
  }
  if(page.length<remaining||maximumRows!==undefined&&rows.length===maximumRows)return rows;
  after=page[page.length-1];
 }
 throw Object.assign(Error('Recuperação atingiu limite de páginas; nenhum resultado parcial foi publicado.'),{code:'FIRESTORE_RECOVERY_LIMIT',statusCode:503});
}
