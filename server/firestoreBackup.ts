import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';

export type BackupManifest={
 version:1;
 format:'cd-firestore-backup-v1';
 createdAt:string;
 sha256:string;
 collections:Record<string,{count:number;sha256:string}>;
 documentCount:number;
 gzip:boolean;
};

export function stableValue(value:unknown):unknown{
 if(Array.isArray(value))return value.map(stableValue);
 if(value instanceof Date)return {__firestoreType:'timestamp',iso:value.toISOString()};
 if(value&&typeof value==='object'){
  const record=value as Record<string,unknown>;
  if(typeof record.toMillis==='function'){
   const millis=record.toMillis();
   if(Number.isSafeInteger(millis))return {__firestoreType:'timestamp',millis};
  }
  if(typeof record.latitude==='number'&&typeof record.longitude==='number'){
   return {__firestoreType:'geopoint',latitude:record.latitude,longitude:record.longitude};
  }
  if(typeof record.toHexString==='function'){
   return {__firestoreType:'bytes',hex:record.toHexString()};
  }
  if(typeof record.path==='string'&&typeof record.firestore!=='undefined'){
   return {__firestoreType:'reference',path:record.path};
  }
  return Object.fromEntries(Object.keys(record).sort().map(key=>[key,stableValue(record[key])]));
 }
 return value;
}

export function restoreStableValue(value:unknown,db?:any):unknown{
 if(Array.isArray(value))return value.map(item=>restoreStableValue(item,db));
 if(value&&typeof value==='object'){
  const record=value as Record<string,unknown>;
  if(record.__firestoreType==='timestamp'){
   if(typeof record.millis==='number')return {__firestoreType:'timestamp',millis:record.millis};
   if(typeof record.iso==='string')return {__firestoreType:'timestamp',iso:record.iso};
  }
  if(record.__firestoreType==='geopoint'&&typeof record.latitude==='number'&&typeof record.longitude==='number'){
   return {__firestoreType:'geopoint',latitude:record.latitude,longitude:record.longitude};
  }
  if(record.__firestoreType==='bytes'&&typeof record.hex==='string'){
   return {__firestoreType:'bytes',hex:record.hex};
  }
  if(record.__firestoreType==='reference'&&typeof record.path==='string'&&db){
   return {__firestoreType:'reference',path:record.path};
  }
  return Object.fromEntries(Object.keys(record).sort().map(key=>[key,restoreStableValue(record[key],db)]));
 }
 return value;
}

export function sha256Text(value:string|Buffer){
 return createHash('sha256').update(value).digest('hex');
}

export function buildFirestoreBackup(collections:Record<string,readonly unknown[]>,createdAt=new Date().toISOString()){
 const stable=Object.fromEntries(Object.entries(collections).sort(([a],[b])=>a.localeCompare(b)).map(([name,rows])=>[name,rows.map(stableValue)]));
 const raw=Buffer.from(JSON.stringify({version:1,collections:stable}));
 const payload=gzipSync(raw);
 const collectionManifest=Object.fromEntries(Object.entries(stable).map(([name,rows])=>[name,{count:(rows as readonly unknown[]).length,sha256:sha256Text(JSON.stringify(rows))}]));
 const manifest:BackupManifest={version:1,format:'cd-firestore-backup-v1',createdAt,sha256:sha256Text(payload),collections:collectionManifest,documentCount:Object.values(collectionManifest).reduce((sum,item)=>sum+item.count,0),gzip:true};
 return {payload,manifest};
}

export function verifyFirestoreBackup(payload:Buffer,manifest:BackupManifest){
 if(manifest.format!== 'cd-firestore-backup-v1'||manifest.gzip!==true||sha256Text(payload)!==manifest.sha256)return false;
 try{
  const parsed=JSON.parse(gunzipSync(payload).toString('utf8'));
  if(parsed.version!==1||!parsed.collections||typeof parsed.collections!=='object')return false;
  let count=0;
  for(const [name,rows] of Object.entries(parsed.collections)){
   if(!Array.isArray(rows)||manifest.collections[name]?.count!==rows.length||sha256Text(JSON.stringify(rows))!==manifest.collections[name]?.sha256)return false;
   count+=rows.length;
  }
  return count===manifest.documentCount;
 }catch{return false;}
}

export async function stageFirestoreBackupManifest(manifest:BackupManifest){
 if(!manifest||manifest.version!==1||manifest.format!== 'cd-firestore-backup-v1'||!/^[a-f0-9]{64}$/.test(manifest.sha256))throw Error('invalid_backup_manifest');
 const [{getFirestoreDb},{doc,runTransaction}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
 const db=getFirestoreDb();if(!db)throw Error('Firestore backup unavailable');
 return runTransaction(db,async tx=>{
  const id=manifest.sha256;
  const ref=doc(db,'_firestore_backups',id),snapshot=await tx.get(ref);
  if(snapshot.exists())return false;
  tx.set(ref,{...manifest,status:'verified',createdAt:manifest.createdAt,storedAt:new Date().toISOString()});
  return true;
 });
}

export async function exportFirestoreCollections(collectionNames:readonly string[],limitPerCollection=500){
  if(!Array.isArray(collectionNames)||!collectionNames.length||collectionNames.length>100)throw Error('invalid_backup_collections');
  const [{getFirestoreDb},{collection,getDocsFromServer,query,limit,orderBy,documentId,startAfter}]=await Promise.all([import('./firebase.ts'),import('./firestoreBudget.ts')]);
  const db=getFirestoreDb();if(!db)throw Error('Firestore backup unavailable');
  if(!Number.isSafeInteger(limitPerCollection)||limitPerCollection<1||limitPerCollection>1000)throw Error('invalid_backup_page_limit');
  const selected=[...new Set(collectionNames)].filter(name=>/^[_A-Za-z][_A-Za-z0-9-]{0,99}$/.test(name));
  if(selected.length!==collectionNames.length)throw Error('invalid_backup_collection_name');
  const collections:Record<string,readonly unknown[]>={};
  for(const name of selected){
   const rows:unknown[]=[];
   let cursor:string|null=null;
   for(let page=0;page<1000;page++){
     let pageQuery=query(collection(db,name),orderBy(documentId()),limit(limitPerCollection));
     if(cursor)pageQuery=query(collection(db,name),orderBy(documentId()),startAfter(cursor),limit(limitPerCollection));
     const snapshot=await getDocsFromServer(pageQuery);
     if(!snapshot.docs.length)break;
     for(const document of snapshot.docs)rows.push({id:document.id,...stableValue(document.data()) as object});
     const next=snapshot.docs[snapshot.docs.length-1]?.id;
     if(!next||next===cursor)throw Error('backup_pagination_stalled');
     cursor=next;
     if(snapshot.docs.length<limitPerCollection)break;
     if(page===999)throw Error('backup_pagination_limit');
   }
   collections[name]=rows;
  }
  const backup=buildFirestoreBackup(collections);
  return backup;
}

export async function restoreFirestoreBackupCreateOnly(db:any,payload:Buffer,manifest:BackupManifest){
  if(!verifyFirestoreBackup(payload,manifest))throw Error('backup_integrity_failed');
  const {gunzipSync}=await import('node:zlib');
  const sdk=await import('firebase/firestore');
  const parsed=JSON.parse(gunzipSync(payload).toString('utf8')) as {collections:Record<string,readonly Record<string,unknown>[]>;
  };
  const toNative=(value:unknown):unknown=>{
   if(Array.isArray(value))return value.map(toNative);
   if(value&&typeof value==='object'){
    const record=value as Record<string,unknown>;
    if(record.__firestoreType==='timestamp'){
     if(typeof record.millis==='number')return sdk.Timestamp.fromMillis(record.millis);
     if(typeof record.iso==='string')return sdk.Timestamp.fromDate(new Date(record.iso));
    }
    if(record.__firestoreType==='geopoint'&&typeof record.latitude==='number'&&typeof record.longitude==='number'){
     return new sdk.GeoPoint(record.latitude,record.longitude);
    }
    if(record.__firestoreType==='bytes'&&typeof record.hex==='string'){
     const hex=record.hex;
     const bytes=Uint8Array.from({length:hex.length/2},(_,i)=>Number.parseInt(hex.slice(i*2,i*2+2),16));
     return sdk.Bytes.fromUint8Array(bytes);
    }
    if(record.__firestoreType==='reference'&&typeof record.path==='string'){
     return sdk.doc(db,record.path);
    }
    return Object.fromEntries(Object.keys(record).sort().map(key=>[key,toNative(record[key])]));
   }
   return value;
  };
  let created=0,existing=0;
  for(const [collectionName,rows] of Object.entries(parsed.collections)){
   if(!/^[_A-Za-z][_A-Za-z0-9-]{0,99}$/.test(collectionName))throw Error('invalid_restore_collection');
   for(const row of rows){
     const id=typeof row.id==='string'&&row.id?row.id:undefined;
     if(!id||id.length>150)throw Error('invalid_restore_document_id');
     const data={...row};delete data.id;
     const changed=await sdk.runTransaction(db,async tx=>{
       const ref=sdk.doc(db,collectionName,id),snapshot=await tx.get(ref);
       if(snapshot.exists())return false;
       tx.set(ref,toNative(data) as Record<string,unknown>);
       return true;
     });
     if(changed)created++;else existing++;
   }
  }
  return {created,existing,documentCount:created+existing};
}
