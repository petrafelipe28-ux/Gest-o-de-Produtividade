import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import * as XLSX from 'xlsx';
const dir=new URL('./.primary-operation-build/',import.meta.url);await mkdir(dir,{recursive:true});after(()=>rm(dir,{recursive:true,force:true}));
const output=await build({entryPoints:['server/db.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'isolated-services',setup(b){
 b.onLoad({filter:/server[\\/](firebase|redis)\.ts$/},async({path})=>{
  const source=await readFile(path,'utf8');const names=[...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]),constants=[...source.matchAll(/export\s+const\s+(\w+)/g)].map(m=>m[1]);
  return {loader:'js',contents:[...names.map(n=>`export const ${n}=(...args)=>globalThis.__primaryServices.${n}?.(...args);`),...constants.map(n=>`export const ${n}=null;`)].join('\n')};
 });
}}]});await writeFile(new URL('db.mjs',dir),output.outputFiles[0].text);
const {db:instance}=await import(new URL('db.mjs',dir).href);
const box=i=>({id:'cx_'+i,caixa:String(1600000000+i),pedido:String(530000000+i),itens:7,data_captacao:'2026-12-14T10:00:00.000Z'});
function fixture(){
 const baseline=Array.from({length:30000},(_,i)=>box(i));const maps=new Map(),calls={reads:0,snapshots:0,firebase:0},users=Array.from({length:5},(_,i)=>({id:'op'+i,nome:'Operador sintético '+i,ativo:true}));let offline=false,lostAck=false;
 const map=key=>{if(!maps.has(key))maps.set(key,new Map());return maps.get(key);};
 const redis={hmget:async(key,...fields)=>{if(offline)throw Error('Redis offline');calls.reads++;return fields.map(f=>map(key).get(f)||null);},hlen:async key=>map(key).size,exists:async key=>map(key).size?1:0,get:async key=>{if(offline)throw Error('Redis offline');calls.reads++;return key==='caixas:importacao:pendentes:20261203'?JSON.stringify([baseline[0]]):null;},hget:async(key,field)=>{if(offline)throw Error('Redis offline');calls.reads++;return map(key).get(field)||null;},hscan:async(key,_cursor,...args)=>{if(offline)throw Error('Redis offline');calls.reads++;const match=args[1]||'*';return ['0',[...map(key)].filter(([k])=>match==='*'||k.startsWith(match.replace('*',''))).flat()];},eval:async(script,n,...args)=>{
  if(offline)throw Error('Redis offline');
  if(script.includes('BASE_INCOMPLETE')){
   const [base,overlay,journal,fingerprint,source,expected,rows,receipt,revision]=args;const m=map(overlay),saved=m.get('receipt:'+fingerprint);if(saved)return ['replay',saved];if((m.get('__revision')||'')!==expected)return ['error','CONCURRENT_IMPORT'];
   const items=JSON.parse(rows);for(const row of items)m.set('box:'+row.caixa,JSON.stringify(row));m.set('__revision',revision);m.set('__source_revision',source);m.set('__count',String(Number(m.get('__count')||0)+items.length));m.set('__receipts',String(Number(m.get('__receipts')||0)+1));m.set('receipt:'+fingerprint,receipt);
   if(lostAck){lostAck=false;throw Error('response lost');}return ['committed',receipt];
  }
  if(script.includes('CONTINGENCIA_DUPLICADA')){
   const [key,field,payload,aliasesRaw]=args,m=map(key);if(m.has(field))return m.get(field);const aliases=JSON.parse(aliasesRaw);if(aliases.some(alias=>m.has(alias)))throw Error('CONTINGENCIA_DUPLICADA');m.set(field,payload);for(const alias of aliases)m.set(alias,field);m.set('__revision',String(Number(m.get('__revision')||0)+1));return payload;
  }
  return 0;
 }};
 const seed={id:'historical-seed',...box(0),separador_id:'op0',separador_nome:users[0].nome,data:'2026-12-13T12:00:00Z',autor:'Gestor sintético'};
 globalThis.__primaryServices={getRedisClient:()=>redis,getDurableCaixasMetadata:async()=>{if(offline)throw Error('Redis offline');return {revision:'official',count:baseline.length};},loadDatabaseStateFromUpstash:async()=>({caixas_base:baseline,supervisores:[{id:'manager',email:'manager@example.invalid',name:'Teste',passwordHash:'synthetic-hash',passwordSalt:'synthetic-salt'}],separadores:users,lancamentos:[seed],tempos_operacao:[],reinicios_produtividade:[],last_sync:'2026-12-14T12:00:00Z'}),isFirestoreQuotaContingency:()=>true,getOperadorEstadoAtividade:async()=>null,getOperadorUltimoBip:async()=>null,loadUltimosBipes:async()=>({}),setOperadorUltimoBip:async()=>{},saveLancamentosToUpstash:async()=>{calls.snapshots++;},saveTemposOperacaoToUpstash:async()=>{calls.snapshots++;},getFirebaseConfigDetails:()=>({}),getFirestoreDb:()=>{calls.firebase++;throw Error('Forbidden Firebase access');}};
 const create=()=>{const db=new instance.constructor();db.scheduleExcelWorkbookUpdate=()=>{};return db;};
 return {create,baseline,redis,calls,users,maps,setOffline:v=>offline=v,setLostAck:v=>lostAck=v};
}
const entry=(i,op)=>({caixa:String(1600000000+i),pedido:String(530000000+i),itens:7,separador_id:op,autor:'Gestor sintético',autor_email:'manager@example.invalid'});
test('30k boxes, five operators, durable retry, restart and Excel in parallel without full snapshots',async()=>{
 const previous=process.env.REDIS_PRIMARY_TEMPORARY;process.env.REDIS_PRIMARY_TEMPORARY='true';try{
  const f=fixture(),db=f.create();assert.equal(await db.initialize(true),true);assert.equal(db.getCaixasBase().length,30000);assert.equal(db.getFirebaseStatus().firestoreSuspended,true);
  const before=f.calls.reads;const started=performance.now();
  for(let round=0;round<1000;round++)for(let op=0;op<5;op++){const found=await db.findCaixaByCode(String(1600000000+1+round*5+op));assert.equal(found.itens,7);}
  assert.equal(f.calls.reads,before,'indexed RAM reads do not query Redis repeatedly');
  const lookupMs=performance.now()-started;
  const extra={caixa:'1699999999',pedido:'599999999',itens:9,data_captacao:'2026-12-14T10:00:00Z'};
  f.setLostAck(true);await assert.rejects(db.bulkUpsertCaixas([extra],'manager'),/response lost/);
  const retry=await db.bulkUpsertCaixas([extra],'manager');assert.equal(retry.skipped,1);assert.equal(db.getCaixasBase().length,30001);
  const exporting=db.generateExcelDownload();
  const rows=await Promise.all(f.users.map((op,i)=>db.addLancamento(entry(i+1,op.id),'primary_operation_'+i)));
  assert.equal(rows.length,5);assert.equal(db.getLancamentos().length,6);assert.equal(f.calls.snapshots,0);
  const buffer=await exporting;const workbook=XLSX.read(buffer,{type:'buffer'});assert.equal(workbook.SheetNames.length,6);
  const baseSheet=workbook.SheetNames.find(x=>/Base/i.test(x));assert.ok(baseSheet);assert.equal(XLSX.utils.sheet_to_json(workbook.Sheets[baseSheet]).length,30001);
  const same=await db.addLancamento(entry(1,'op0'),'primary_operation_0');assert.equal(db.getLancamentos().length,6);assert.ok(same);
  const restarted=f.create();assert.equal(await restarted.initialize(true),true);assert.equal(restarted.getCaixasBase().length,30001);assert.equal(restarted.getLancamentos().length,6);
  assert.equal(f.calls.firebase,0);assert.equal(restarted.data.supervisores[0].passwordHash,'synthetic-hash');
  f.setOffline(true);await assert.rejects(restarted.bulkUpsertCaixas([{...extra,caixa:'1699999998'}],'manager'),/offline/);assert.equal(restarted.getCaixasBase().length,30001);
  const recovery=f.create();await assert.rejects(recovery.initialize(true),/offline/);assert.equal(recovery.hasRecoveredOperationalData(),false);
  console.info(JSON.stringify({benchmark:'30k-five-operators',indexedLookups:5000,lookupMs:Math.round(lookupMs),redisReadsDuringLookups:0,redisSnapshotWritesDuringLots:f.calls.snapshots,firebaseCalls:f.calls.firebase,excelSheets:6,rssMiB:Math.round(process.memoryUsage().rss/1024**2)}));
 }finally{if(previous===undefined)delete process.env.REDIS_PRIMARY_TEMPORARY;else process.env.REDIS_PRIMARY_TEMPORARY=previous;}
});
