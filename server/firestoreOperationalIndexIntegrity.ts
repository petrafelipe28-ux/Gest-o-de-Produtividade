import {caixaAliases} from './caixaLookupIndex.ts';

export type OperationalIndexRow={id:string;ownerId:string};
/** Verify an authoritative index snapshot against every live row before any mutation. */
export function validateOperationalIndexSnapshot(
 rows:readonly {id:string;caixa:string;pedido:string}[],
 indexRows:readonly OperationalIndexRow[]
):void{
 if(!Array.isArray(rows)||!Array.isArray(indexRows))throw Error('FIRESTORE_OPERATIONAL_CORRUPT_INDEX');
 const expected=new Map<string,string>();
 const ids=new Set<string>();
 for(const row of rows){
  if(!row||typeof row.id!=='string'||!row.id||typeof row.caixa!=='string'||typeof row.pedido!=='string'||ids.has(row.id))
   throw Error('FIRESTORE_OPERATIONAL_CORRUPT_INDEX');
  ids.add(row.id);
  for(const alias of new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)])){
   const previous=expected.get(alias);
   if(previous&&previous!==row.id)throw Error('FIRESTORE_OPERATIONAL_ALIAS_COLLISION');
   expected.set(alias,row.id);
  }
 }
 const seen=new Set<string>();
 for(const entry of indexRows){
  if(!entry||typeof entry.id!=='string'||!entry.id||typeof entry.ownerId!=='string'||!entry.ownerId||
     seen.has(entry.id)||expected.get(entry.id)!==entry.ownerId)
   throw Error('FIRESTORE_OPERATIONAL_CORRUPT_INDEX');
  seen.add(entry.id);
 }
 if(seen.size!==expected.size)throw Error('FIRESTORE_OPERATIONAL_CORRUPT_INDEX');
}
