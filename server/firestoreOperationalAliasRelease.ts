import {caixaAliases} from './caixaLookupIndex.ts';

export type IndexedRemovalRow={id:string;caixa:string;pedido:string};
export type AliasRelease={alias:string;ownerId:string};

/** Derive the exact aliases that a removal may release, refusing shared ownership. */
export function prepareOperationalAliasRelease(rows:readonly IndexedRemovalRow[],removedIds:readonly string[]):AliasRelease[]{
 if(!Array.isArray(rows)||!Array.isArray(removedIds)||removedIds.length===0||
    removedIds.some(id=>typeof id!=='string'||!id)||new Set(removedIds).size!==removedIds.length)
  throw Error('FIRESTORE_OPERATIONAL_INVALID_ALIAS_RELEASE');
 const owners=new Map<string,string>();
 const rowIds=new Set<string>();
 for(const row of rows){
  if(!row||typeof row.id!=='string'||!row.id||typeof row.caixa!=='string'||typeof row.pedido!=='string'||rowIds.has(row.id))
   throw Error('FIRESTORE_OPERATIONAL_CORRUPT_ALIAS_SOURCE');
  rowIds.add(row.id);
  for(const alias of new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)])){
   const prior=owners.get(alias);
   if(prior&&prior!==row.id)throw Error('FIRESTORE_OPERATIONAL_ALIAS_COLLISION');
   owners.set(alias,row.id);
  }
 }
 const selected=new Set(removedIds);
 if([...selected].some(id=>!rowIds.has(id)))throw Error('FIRESTORE_OPERATIONAL_ALIAS_MISSING_ROW');
 return [...owners].filter(([,ownerId])=>selected.has(ownerId))
  .map(([alias,ownerId])=>({alias,ownerId})).sort((a,b)=>a.alias.localeCompare(b.alias));
}
