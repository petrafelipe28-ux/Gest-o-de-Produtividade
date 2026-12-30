import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import Redis from 'ioredis';

const args=new Map(process.argv.slice(2).map((value,index,array)=>value.startsWith('--')?[value.slice(2),array[index+1]]:[value,undefined]).filter(([key])=>key));
const host=String(args.get('host')||'127.0.0.1');
const port=Number(args.get('port')||16379);
const output=resolve(String(args.get('output')||'.migration-rdb-report'));
if(host!=='127.0.0.1'||!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('isolated_loopback_only');

const redis=new Redis({host,port,connectTimeout:3000,commandTimeout:5000,maxRetriesPerRequest:1});
const mask=value=>{
 const raw=String(value||'');
 return raw?createHash('sha256').update(raw).digest('hex').slice(0,16):null;
};
const hscan=async(key)=>{
 const out=[];
 let cursor='0';
 do{
  const [next,fields]=await redis.hscan(key,cursor,'COUNT','1000');
  cursor=next;
  for(let i=0;i<fields.length;i+=2)out.push([fields[i],fields[i+1]]);
 }while(cursor!=='0');
 return out;
};
const scanKeys=async()=>{
 const out=[];let cursor='0';
 do{
  const [next,keys]=await redis.scan(cursor,'COUNT','1000');
  cursor=next;out.push(...keys);
 }while(cursor!=='0');
 return [...new Set(out)].sort();
};

try{
 await redis.ping();
 const keys=await scanKeys();
 const structures=[];
 for(const key of keys){
  const type=await redis.type(key);
  const ttl=await redis.ttl(key);
  let size=0;
  if(type==='hash')size=await redis.hlen(key);
  if(type==='list')size=await redis.llen(key);
  if(type==='set')size=await redis.scard(key);
  if(type==='zset')size=await redis.zcard(key);
  if(type==='string')size=await redis.strlen(key);
  structures.push({keyPattern:`sha256:${mask(key)}`,type,ttl,size});
 }
 const base=await hscan('base:caixas:v2');
 const overlay=await hscan('base:caixas:redis_primary:v1');
 const legacyRaw=await redis.get('upstash:caixas_base');
 let legacy=[];
 try{const parsed=JSON.parse(legacyRaw||'[]');legacy=Array.isArray(parsed)?parsed:Object.values(parsed||{});}catch{}
 const legacyIds=new Map();
 for(const row of legacy)legacyIds.set(typeof row?.id==='string'?row.id:mask(JSON.stringify(row)),row);
 const baseIds=new Map(base.filter(([field])=>field.startsWith('box:')).map(([field,raw])=>{try{const row=JSON.parse(raw);return [typeof row?.id==='string'?row.id:field,row];}catch{return [field,null];}}));
 const overlayIds=new Map(overlay.filter(([field])=>field.startsWith('box:')).map(([field,raw])=>{try{const row=JSON.parse(raw);return [typeof row?.id==='string'?row.id:field,row];}catch{return [field,null];}}));
 const baseSet=new Set(baseIds.keys()),overlaySet=new Set(overlayIds.keys()),legacySet=new Set(legacyIds.keys());
 const journal=await hscan('upstash:lancamentos:contingencia:v1');
 let validJson=0,invalidJson=0,receipt=0,tombstone=0,correction=0,unknown=0;
 for(const [field,raw] of journal){
  if(!field.startsWith('r:'))continue;
  try{
   const value=JSON.parse(raw);validJson++;
   const hasTombstone=Array.isArray(value.removedRows)&&value.removedRows.length>0;
   const hasCorrection=!!value.firebaseCorrection||!!value.provisionalRemoval||!!value.provisionalCompletion||Array.isArray(value.pickingCompletions)&&value.pickingCompletions.length>0;
   if(hasTombstone)tombstone++;else if(hasCorrection)correction++;else if(Array.isArray(value.rows)&&value.rows.length)receipt++;else unknown++;
  }catch{invalidJson++;}
 }
 const outbox=await hscan('sharepoint:pedidos:outbox:v1');
 const ack=await hscan('sharepoint:pedidos:ack:v1');
 let pending=0,lease=0,retry=0,permanent=0,unknownOutbox=0;
 for(const [,raw] of outbox){
  try{
   const value=JSON.parse(raw);
   if(value.status==='permanent'||value.lastError&&value.retryAt===0)permanent++;
   else if(value.status==='retry'||Number(value.retryAt||0)>0)retry++;
   else if(Number(value.leaseExpiresAt||0)>Date.now())lease++;
   else pending++;
  }catch{unknownOutbox++;}
 }
 const confirmedChanges=await hscan('upstash:caixas_base:confirmed_changes:v1');
 let changeUpserts=0,changeDeletions=0,changeMissingItem=0,changeInvalid=0;
 for(const [,raw] of confirmedChanges){
  try{
   const value=JSON.parse(raw);
   if(!Object.hasOwn(value,'item'))changeMissingItem++;
   else if(value.item===null)changeDeletions++;
   else if(value.item&&typeof value.item==='object')changeUpserts++;
   else changeInvalid++;
  }catch{changeInvalid++;}
 }
  const stableRow=(value)=>typeof value==='object'&&value!==null?stableValue(value):null;
  const stableValue=(value)=>{
   if(Array.isArray(value))return JSON.stringify(value.map(stableValue));
   if(value&&typeof value==='object')return JSON.stringify(Object.fromEntries(Object.keys(value).sort().map(key=>[key,stableValue(value[key])])));
   return JSON.stringify(value);
  };
  const inventory=[];
  const allBoxIds=new Set([...baseIds.keys(),...overlayIds.keys(),...legacyIds.keys()]);
  for(const id of [...allBoxIds].sort()){
   const baseRow=baseIds.get(id)||null,overlayRow=overlayIds.get(id)||null,legacyRow=legacyIds.get(id)||null;
   const present={base:baseIds.has(id),overlay:overlayIds.has(id),legacy:legacyIds.has(id)};
   const count=Number(present.base)+Number(present.overlay)+Number(present.legacy);
   let classification;
   if((present.base&&baseRow===null)||(present.overlay&&overlayRow===null)||(present.legacy&&legacyRow===null))classification='invalid-record';
   else if(count===1)classification=present.base?'base-exclusive':present.overlay?'overlay-exclusive':'legacy-exclusive';
   else if(new Set([...(present.base?[stableRow(baseRow)]:[]),...(present.overlay?[stableRow(overlayRow)]:[]),...(present.legacy?[stableRow(legacyRow)]:[])]).size>1)classification='divergent-overlap';
   else classification='identical-overlap';
   inventory.push({idDigest:mask(id),classification,base:present.base,overlay:present.overlay,legacy:present.legacy});
  }
  const journalInventory=[];
  for(const [field,raw] of journal){
   let classification='unknown';
   try{
    const value=JSON.parse(raw);
    const hasTombstone=Array.isArray(value.removedRows)&&value.removedRows.length>0;
    const hasCorrection=!!value.firebaseCorrection||!!value.provisionalRemoval||!!value.provisionalCompletion||Array.isArray(value.pickingCompletions)&&value.pickingCompletions.length>0;
    classification=hasTombstone?'tombstone':hasCorrection?'confirmed-correction':Array.isArray(value.rows)&&value.rows.length?'receipt':'unknown';
   }catch{classification='invalid-json';}
   journalInventory.push({idDigest:mask(field),fieldType:field.startsWith('r:')?'receipt':'other',classification});
  }
 const report={
  generatedAt:new Date().toISOString(),source:'isolated-rdb-copy',sha256Restriction:'manifest_external',scope:'inventory-only; no destination, deletion, event or precedence reconciliation',
  structures,counts:{realKeys:keys.length,baseFields:base.length,overlayFields:overlay.length,legacyRecords:legacy.length,journalFields:journal.length,rFields:journal.filter(([field])=>field.startsWith('r:')).length,outboxItems:outbox.length,ackItems:ack.length,confirmedChanges:confirmedChanges.length},
  reconciliation:{
   baseExclusive:[...baseSet].filter(id=>!overlaySet.has(id)&&!legacySet.has(id)).length,
   overlayExclusive:[...overlaySet].filter(id=>!baseSet.has(id)&&!legacySet.has(id)).length,
   legacyExclusive:[...legacySet].filter(id=>!baseSet.has(id)&&!overlaySet.has(id)).length,
   baseOverlayShared:[...baseSet].filter(id=>overlaySet.has(id)).length,
   baseLegacyShared:[...baseSet].filter(id=>legacySet.has(id)).length,
   overlayLegacyShared:[...overlaySet].filter(id=>legacySet.has(id)).length
  },
  journal:{validJson,invalidJson,receipt,tombstone,correction,unknown},
  outbox:{pending,lease,retry,permanent,unknown:unknownOutbox},
  confirmedChanges:{upserts:changeUpserts,deletions:changeDeletions,missingItem:changeMissingItem,invalid:changeInvalid},
  inventory:{
   boxes:inventory,
   journal:journalInventory,
   precedence:{rule:'captured historical source is never presumed canonical',base:'baseline; validate revision and completeness before use',overlay:'additive overlay; mergePrimaryCaixas rejects divergent box or ID conflicts',legacy:'separate JSON representation; compare records before use'}
  },
  verdict:{authorityReady:false,destinationValidation:'not-executed',destructiveChanges:false}
 };
 await mkdir(output,{recursive:true});
 await writeFile(join(output,'reconciliation.json'),JSON.stringify(report,null,2),{mode:0o600});
 const csv=[
  'structure,found,type,size,destination,status',
  ...structures.map(row=>[row.keyPattern,row.type,row.type,row.size,'pending','reconciled-inventoried'].join(',')),
  'box_id,classification,base,overlay,legacy,destination,status',
  ...inventory.map(row=>[row.idDigest,row.classification,row.base,row.overlay,row.legacy,'pending','inventory-only'].join(',')),
  'journal_field,field_type,classification,destination,status',
  ...journalInventory.map(row=>[row.idDigest,row.fieldType,row.classification,'pending','inventory-only'].join(',')),
 ].join('\n');
 await writeFile(join(output,'reconciliation.csv'),csv,{mode:0o600});
 process.stdout.write(JSON.stringify({report:`${output}/reconciliation.json`,counts:report.counts}));
}finally{
 await redis.quit();
}
