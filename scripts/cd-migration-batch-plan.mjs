// Pure offline batch planning. Not an importer and never opens a connection.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='projects/cd-produtividade/databases/(default)/documents/';
const allowed=new Set(['caixas_base','lancamentos','supervisores','separadores','tempos_ociosos','tempos_operacao','reinicios_produtividade','produtos','zeragens_metricas','exclusoes_metricas_antigas','caixas_base_changes','config','_launch_snapshots','_canonical_caixas_snapshots']);
const hash=s=>createHash('sha256').update(s).digest('hex');
const bytes=o=>Buffer.byteLength(JSON.stringify(o));
function field(v,depth=0){
 if(depth>18)throw Error('depth_limit');
 if(v===null)return {nullValue:null};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='number'&&Number.isFinite(v)){
  if(Number.isSafeInteger(v))return {integerValue:String(v)};
  if(Number.isInteger(v))throw Error('unsafe_integer');
  return {doubleValue:v};
 }
 if(Array.isArray(v)){
  if(v.some(Array.isArray))throw Error('nested_array');
  return {arrayValue:{values:v.map(x=>field(x,depth+1))}};
 }
 if(v&&Object.getPrototypeOf(v)===Object.prototype)return {mapValue:{fields:fields(v,depth+1)}};
 throw Error('unsupported_value');
}
function fields(obj,depth=0){
 if(!obj||Object.getPrototypeOf(obj)!==Object.prototype)throw Error('invalid_fields');
 const out=Object.create(null);
 for(const k of Object.keys(obj).sort()){
  if(!k||/^__.*__$/.test(k)||Buffer.byteLength(k)>1500)throw Error('invalid_field_name');
  out[k]=field(obj[k],depth);
 }
 return out;
}
function plan(records){
 if(!Array.isArray(records)||!records.length)throw Error('no_records');
 const seen=new Set(),writes=[];
 for(const r of records){
  if(!allowed.has(r.collection)||typeof r.id!=='string'||!r.id||r.id.includes('/')||['.','..'].includes(r.id)||/^__.*__$/.test(r.id)||Buffer.byteLength(r.id)>1500)throw Error('invalid_destination');
  if(!['config','_launch_snapshots','_canonical_caixas_snapshots'].includes(r.collection)&&r.data?.id!==r.id)throw Error('id_mismatch');
  const name=root+r.collection+'/'+r.id;
  if(seen.has(name))throw Error('duplicate_destination');seen.add(name);
  const write={update:{name,fields:fields(r.data)},currentDocument:{exists:false}};
  const documentBytes=bytes(write);
  // Collection and encoded size diagnose schema limits without logging IDs/data.
  if(documentBytes>750000)throw Error(`oversize_document:${r.collection}:${documentBytes}`);
  writes.push(write);
 }
 writes.sort((a,b)=>a.update.name<b.update.name?-1:a.update.name>b.update.name?1:0);
 const planId=hash(JSON.stringify(writes)),batches=[];
 let pending=[];
 const finish=()=>{
  if(!pending.length)return;
  const index=batches.length,checksum=hash(JSON.stringify(pending));
  const receipt={update:{name:root+'_migration_receipts/'+planId+'-'+index,fields:fields({planId,index,checksum,count:pending.length})},currentDocument:{exists:false}};
  const body={writes:[...pending,receipt]};
  if(bytes(body)>8_000_000)throw Error('oversize_batch');
  batches.push({index,checksum,documents:pending.length,chargedWrites:body.writes.length,body});
  pending=[];
 };
 for(const w of writes){
  if(pending.length>=249||bytes({writes:[...pending,w]})>7_900_000)finish();
  pending.push(w);
 }
 finish();
 const days=[];let day=[];
 for(const b of batches){if(day.reduce((s,x)=>s+x.chargedWrites,0)+b.chargedWrites>10000){days.push(day);day=[];}day.push(b);}
 if(day.length)days.push(day);
 return {status:'offline_draft_not_authorized',planId,documents:writes.length,totalWrites:writes.length+batches.length,batches,days:days.map(d=>({batches:d.map(b=>b.index),plannedWrites:d.reduce((s,b)=>s+b.chargedWrites,0)}))};
}
export {plan};
if(process.argv.includes('--self-test')){
 const rows=Array.from({length:10002},(_,i)=>({collection:'caixas_base',id:'synthetic-'+i,data:{id:'synthetic-'+i,caixa:String(i),itens:1}}));
 const a=plan(rows),b=plan([...rows].reverse());
 assert.equal(a.planId,b.planId);
 assert.equal(a.documents,10002);assert.equal(a.batches.length,41);
 assert.equal(a.totalWrites,10043);assert.equal(a.days.length,2);
 assert(a.days.every(d=>d.plannedWrites<=10000));
 assert(a.batches.every(b=>b.body.writes.length<=250&&b.body.writes.every(w=>w.currentDocument.exists===false)));
 assert.throws(()=>plan([rows[0],rows[0]]),/duplicate_destination/);
 assert.throws(()=>plan([{...rows[0],collection:'unknown'}]),/invalid_destination/);
 assert.throws(()=>plan([{...rows[0],data:{...rows[0].data,id:'other'}}]),/id_mismatch/);
 assert.throws(()=>plan([{...rows[0],data:{...rows[0].data,itens:Infinity}}]),/unsupported_value/);
 console.log(JSON.stringify({status:'synthetic_pass',documents:a.documents,batches:a.batches.length,totalWrites:a.totalWrites,plannedDays:a.days.length,networkRequests:0}));
}
