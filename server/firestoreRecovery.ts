import {createHash,randomUUID} from 'node:crypto';

export type RecoveryScan={id:string;day:string;code:string;operatorId:string;operatorName:string;actorId:string;actorName:string;createdAt:string;status:'pending-verification'};

export function recoveryScanId(day:string,code:string){
 return createHash('sha256').update(JSON.stringify([day,code])).digest('hex');
}

export function buildRecoveryScan(day:string,code:string,operator:{id:string;nome:string},actor:{id:string;name:string},now=new Date()){
 const id=recoveryScanId(day,code);
 return {id,day,code,operatorId:operator.id,operatorName:operator.nome,actorId:actor.id,actorName:actor.name,createdAt:now.toISOString(),status:'pending-verification'} as RecoveryScan;
}

async function firestoreModules(){
 const [{getFirestoreDb},budget]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
 return {getFirestoreDb,...budget};
}

export async function stageRecoveryScan(scan:RecoveryScan){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore recovery unavailable');
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_recovery_scans',scan.id),snapshot=await tx.get(ref);
  if(snapshot.exists()){
   const old=snapshot.data();
   if(old.status==='pending-verification'&&old.operatorId!==scan.operatorId)throw Object.assign(Error('Caixa já recebida em outra fila provisória.'),{statusCode:409});
   return old;
  }
  tx.set(ref,scan);
  return scan;
 });
}

export async function quarantineFirestoreRecord(kind:string,source:string,record:Record<string,unknown>,reason:string){
 const {getFirestoreDb,doc,runTransaction}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore quarantine unavailable');
 const id=createHash('sha256').update(JSON.stringify([kind,source,record])).digest('hex');
 return runTransaction(db,async tx=>{
  const ref=doc(db,'_migration_quarantine',id),snapshot=await tx.get(ref);
  if(snapshot.exists())return false;
  tx.set(ref,{kind,source,reason,status:'quarantined',record,createdAt:new Date().toISOString(),reviewToken:randomUUID()});
  return true;
 });
}

export async function listFirestoreRecoveryScans(limit=100){
 const {getFirestoreDb,collection,query,where,limit:limitQuery,getDocsFromServer}=await firestoreModules();
 const db=getFirestoreDb();if(!db)throw Error('Firestore recovery unavailable');
 if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('invalid_recovery_limit');
 const snapshot=await getDocsFromServer(query(collection(db,'_recovery_scans'),where('status','==','pending-verification'),limitQuery(limit)));
 return snapshot.docs.map(document=>({id:document.id,...document.data()}));
}
