import {createHash,randomUUID} from 'node:crypto';

export type BoxMigrationRow = {
 id?: unknown;
 caixa?: unknown;
 pedido?: unknown;
 itens?: unknown;
 [key:string]:unknown;
};

export function migrationFingerprint(value:unknown){
 return createHash('sha256').update(JSON.stringify(value,(key,v)=>key.startsWith('password')?undefined:v)).digest('hex');
}

export function deterministicMigrationId(prefix:string,value:unknown){
 const digest=migrationFingerprint(value);
 return `${prefix}-${digest.slice(0,32)}`;
}

function boxCode(value:unknown){
 if(typeof value!=='string')return '';
 return value.trim().toUpperCase();
}

export function reconcileAvailableBoxes(base:readonly BoxMigrationRow[],legacy:readonly BoxMigrationRow[],overlay:readonly BoxMigrationRow[],pending:readonly BoxMigrationRow[]=[]){
 const baseById=new Map<string,BoxMigrationRow>();
 const baseByCode=new Map<string,BoxMigrationRow>();
 const legacyById=new Map<string,BoxMigrationRow>();
 const overlayById=new Map<string,BoxMigrationRow>();
 for(const row of base){
  const id=typeof row.id==='string'?row.id:'',code=boxCode(row.caixa);
  if(id)baseById.set(id,row);
  if(code)baseByCode.set(code,row);
 }
 for(const row of legacy)if(typeof row.id==='string')legacyById.set(row.id,row);
 for(const row of overlay)if(typeof row.id==='string')overlayById.set(row.id,row);
 const accepted=[...baseById.values()];
 const baseCodes=new Set(baseByCode.keys());
 const quarantine:BoxMigrationRow[]=[];
 for(const row of overlay){
  const id=typeof row.id==='string'?row.id:'',code=boxCode(row.caixa);
  if(!id||!code||baseById.has(id)||baseCodes.has(code)){quarantine.push({...row,migrationStatus:'conflict',reason:'overlay_conflicts_with_base'});}
  else accepted.push(row);
 }
 for(const row of legacy){
  const id=typeof row.id==='string'?row.id:'';
  if(id&&baseById.has(id))continue;
  quarantine.push({...row,migrationStatus:'quarantined',reason:'legacy_id_not_in_official_base'});
 }
 for(const row of pending){
  const code=boxCode(row.caixa);
  const id=typeof row.id==='string'?row.id:'';
  if(!id||!code||baseCodes.has(code)||overlayById.has(id)){
   quarantine.push({...row,migrationStatus:'quarantined',reason:'pending_requires_reconciliation'});
  }
 }
 return {
  accepted,
  quarantine,
  summary:{
   base:baseById.size,
   legacy:legacyById.size,
   overlay:overlayById.size,
   commonLegacyBase:[...legacyById.keys()].filter(id=>baseById.has(id)).length,
   legacyExclusive: [...legacyById.keys()].filter(id=>!baseById.has(id)).length,
   overlayExclusive:[...overlayById.keys()].filter(id=>!baseById.has(id)).length,
   pending:pending.length,
   quarantined:quarantine.length
  }
 };
}

export function buildCreateOnlyMigrationRecord(collection:string,id:string,data:Record<string,unknown>,sourceFingerprint:string){
 if(!collection||!id||id.length>150||!data||typeof data!=='object'||Array.isArray(data))throw Error('invalid_migration_record');
 return {collection,id,data:{...data,migration:{sourceFingerprint,importedAt:new Date().toISOString(),idempotencyKey:migrationFingerprint([collection,id,sourceFingerprint])}}};
}

export async function stageCreateOnlyFirestoreRecords(records:readonly {collection:string;id:string;data:Record<string,unknown>}[]){
 const [{getFirestoreDb},{doc,runTransaction}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
 const db=getFirestoreDb();if(!db)throw Error('Firestore migration unavailable');
 let created=0,existing=0;
 for(const record of records){
  await runTransaction(db,async tx=>{
   const ref=doc(db,record.collection,record.id);
   const snapshot=await tx.get(ref);
   if(snapshot.exists()){existing++;return false;}
   tx.set(ref,record.data);
   created++;
   return true;
  });
 }
 return {created,existing};
}

export async function stageFirestoreOutboxMigration(items:readonly {pedido:string;chave_evento:string;event:Record<string,unknown>}[]){
 const [{getFirestoreDb},{doc,runTransaction}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
 const db=getFirestoreDb();if(!db)throw Error('Firestore outbox unavailable');
 let created=0,existing=0;
 for(const item of items){
  if(!item.pedido||item.pedido.length>150||!item.chave_evento||!item.event||typeof item.event!=='object')throw Error('invalid_migration_outbox');
  await runTransaction(db,async tx=>{
   const ref=doc(db,'_sharepoint_outbox',item.pedido);
   const snapshot=await tx.get(ref);
   if(snapshot.exists()){existing++;return false;}
   tx.set(ref,{pedido:item.pedido,chave_evento:item.chave_evento,event:item.event,createdAt:new Date().toISOString(),leaseOwner:null,leaseExpiresAt:0,migrationSource:'redis-backup',migrationImportId:randomUUID()});
   created++;
   return true;
  });
 }
 return {created,existing};
}

