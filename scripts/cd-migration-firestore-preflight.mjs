/** Validate Firestore batchGet's found/missing set without returning payloads. */
export function existingDocumentNames(requested,entries){
 if(!Array.isArray(requested)||new Set(requested).size!==requested.length||
    !Array.isArray(entries)||entries.length!==requested.length)throw Error('destination_preflight_invalid');
 const allowed=new Set(requested),seen=new Set(),found=[];
 for(const item of entries){
  const name=item?.found?.name??item?.missing;
  if(typeof name!=='string'||!allowed.has(name)||seen.has(name)||!!item.found===!!item.missing)throw Error('destination_preflight_invalid');
  seen.add(name);if(item.found)found.push(name);
 }
 return found;
}
