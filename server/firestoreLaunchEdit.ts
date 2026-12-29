import type {OperationalSnapshot, createOperationalRepository} from './firestoreOperationalRepository.ts';

type Row = {id:string; [key:string]:unknown};
type Repo = ReturnType<typeof createOperationalRepository>;

/** Both the launch data and the roster used to validate the edit participate in CAS. */
export async function commitFreshLaunchEdits(repository:Repo, input:{
 launches:OperationalSnapshot; roster:OperationalSnapshot; items:Row[];
}):Promise<{lancamentos:OperationalSnapshot;separadores:OperationalSnapshot}>{
 const [launches,roster]=await Promise.all([repository.load('lancamentos'),repository.load('separadores')]);
 if(launches.revision!==input.launches.revision||roster.revision!==input.roster.revision||
    JSON.stringify(launches.rows)!==JSON.stringify(input.launches.rows)||
    JSON.stringify(roster.rows)!==JSON.stringify(input.roster.rows))
  throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT',statusCode:409});
 const current=launches.rows as Row[];
 const replacements=new Map(input.items.map(item=>[item.id,item]));
 if(current.some(row=>typeof row.id!=='string'||!row.id)||new Set(current.map(row=>row.id)).size!==current.length||
    replacements.size!==input.items.length||input.items.some(item=>!item.id||!current.some(row=>row.id===item.id)))
  throw Error('FIRESTORE_OPERATIONAL_INVALID_EDIT');
 const next=current.map(row=>replacements.get(row.id)||row);
 let committed:Record<string,OperationalSnapshot>;
 try{
  committed=await repository.replaceBatch([
   {collection:'lancamentos',expectedRevision:launches.revision,rows:next},
   {collection:'separadores',expectedRevision:roster.revision,rows:roster.rows}
  ]);
 }catch(error){
  if((error as {code?:string})?.code==='FIRESTORE_OPERATIONAL_CONFLICT')
   throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT',statusCode:409});
  throw error;
 }
 return {lancamentos:committed.lancamentos,separadores:committed.separadores};
}
