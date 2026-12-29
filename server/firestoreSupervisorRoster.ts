import type {FreshBootstrapSupervisor} from './firestoreFreshBootstrap.ts';

type SupervisorReader = {list():Promise<FreshBootstrapSupervisor[]>};
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,item)=>
 item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);

/** A Firestore document key must not silently replace a conflicting payload id. */
export function assertSupervisorDocumentIdentity(pathId:string,value:unknown):FreshBootstrapSupervisor{
 if(!value||typeof value!=='object'||Array.isArray(value)||
    typeof (value as FreshBootstrapSupervisor).id!=='string'||
    (value as FreshBootstrapSupervisor).id!==pathId)
  throw Error('FIRESTORE_SUPERVISOR_DOCUMENT_ID_MISMATCH');
 return value as FreshBootstrapSupervisor;
}

/** Read-only roster recovery. Two identical complete reads are necessary but
 * not sufficient to prove an atomic snapshot across concurrent writers. */
export async function readStableSupervisorRoster(
 reader:SupervisorReader, bootstrap:FreshBootstrapSupervisor
):Promise<FreshBootstrapSupervisor[]>{
 const verify=(rows:FreshBootstrapSupervisor[])=>{
  if(!Array.isArray(rows)||!rows.length)throw Error('FIRESTORE_SUPERVISOR_ROSTER_MISSING');
  const ids=new Set<string>(),emails=new Set<string>();
  for(const row of rows){
   if(!row||typeof row.id!=='string'||!row.id.trim()||
      typeof row.name!=='string'||!row.name.trim()||
      typeof row.email!=='string'||!row.email.trim()||
      typeof row.role!=='string'||!row.role.trim()||
      typeof row.passwordHash!=='string'||!row.passwordHash||
      typeof row.passwordSalt!=='string'||!row.passwordSalt)
     throw Error('FIRESTORE_SUPERVISOR_ROSTER_INVALID');
   const email=row.email.trim().toLowerCase();
   if(ids.has(row.id)||emails.has(email))throw Error('FIRESTORE_SUPERVISOR_ROSTER_DUPLICATE');
   ids.add(row.id);emails.add(email);
  }
  const included=rows.find(row=>row.id===bootstrap.id);
  if(!included||canonical(included)!==canonical(bootstrap))
   throw Error('FIRESTORE_SUPERVISOR_BOOTSTRAP_CONFLICT');
 };
 const first=await reader.list();verify(first);
 const second=await reader.list();verify(second);
 const normalized=(rows:FreshBootstrapSupervisor[])=>canonical([...rows].sort((a,b)=>a.id.localeCompare(b.id)));
 if(normalized(first)!==normalized(second))throw Error('FIRESTORE_SUPERVISOR_ROSTER_CHANGED');
 return second;
}

/** Recheck identity records after operational/candidate recovery but before
 * publishing RAM. This reduces a race window; it is not a global transaction. */
export async function assertSupervisorRosterUnchanged(
 reader:SupervisorReader, bootstrap:FreshBootstrapSupervisor, previous:readonly FreshBootstrapSupervisor[]
):Promise<void>{
 const current=await readStableSupervisorRoster(reader,bootstrap);
 const normalized=(rows:readonly FreshBootstrapSupervisor[])=>
  canonical([...rows].sort((a,b)=>a.id.localeCompare(b.id)));
 if(normalized(current)!==normalized(previous))
  throw Error('FIRESTORE_SUPERVISOR_ROSTER_CHANGED');
}
