import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['server/sharepointContract.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {checkSharePointAck,isOrderRejection,sharePointRetryDelay}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const event={pedido:'123456789',operacao:'UPSERT',chave_evento:'fixture'};
test('só confirma gravação após resposta de sucesso com identidade e operação exatas',()=>{
  assert.equal(checkSharePointAck(200,{ok:true,...event},event),null);
  assert.notEqual(checkSharePointAck(202,{ok:true,...event},event),null);
  assert.notEqual(checkSharePointAck(500,{ok:true,...event},event),null);
  assert.notEqual(checkSharePointAck(200,null,event),null);
  for(const body of [{ok:false,...event},{ok:true,...event,pedido:'outro'},{ok:true,...event,operacao:'DELETE'},{ok:true,...event,chave_evento:'outro'}])assert.notEqual(checkSharePointAck(200,body,event),null);
});

test('somente rejeição explícita correlacionada é isolada; falhas gerais não são ignoradas',()=>{
 const body={ok:false,escopo:'pedido',...event};
 for(const status of [400,409,422])assert.equal(isOrderRejection(status,body,event),true);
 for(const status of [200,202,401,403,429,500,503])assert.equal(isOrderRejection(status,body,event),false);
 for(const invalid of [null,{...body,escopo:'fluxo'},{...body,pedido:'outro'},{...body,chave_evento:'outro'},{...body,ok:true}])assert.equal(isOrderRejection(422,invalid,event),false);
 assert.equal(sharePointRetryDelay(1),60_000);
 assert.equal(sharePointRetryDelay(2),120_000);
 assert.equal(sharePointRetryDelay(99),3600_000);
});

const workerCode=(await build({entryPoints:['server/sharepointOutbox.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-redis-and-firestore',setup(build){
 build.onResolve({filter:/^\.\/redis$/},()=>({path:'fake-redis',namespace:'fixture'}));
 build.onResolve({filter:/^\.\/firestoreSharePointOutbox$/},()=>({path:'fake-firestore-outbox',namespace:'fixture'}));
 build.onLoad({filter:/^fake-redis$/,namespace:'fixture'},()=>({contents:'export function getRedisClient(){return globalThis.__sharePointFixtureRedis}',loader:'js'}));
 build.onLoad({filter:/^fake-firestore-outbox$/,namespace:'fixture'},()=>({contents:'export const stageFirestoreOutbox=async()=>0;export const countFirestoreOutbox=async()=>({pending:0,ack:0});export const dispatchFirestoreOutbox=async()=>0;',loader:'js'}));
}}]})).outputFiles[0].text;
const {SharePointOutbox,createSharePointHistoryGuard,makeEvent}=await import('data:text/javascript;base64,'+Buffer.from(workerCode).toString('base64'));
test('worker preserva rejeitado, confirma os demais e pausa diante de ACK incerto',async()=>{
 const oldFetch=globalThis.fetch,oldReady=process.env.SHAREPOINT_UPSERT_READY;
 const pending=new Map(),acks=new Map();let scanCount=0;
 const mk=(pedido)=>({pedido,caixa:'C'+pedido,separador_nome:'Teste',itens:3,data:'2026-12-09T12:00:00Z',autor:'Teste'});
 const history=['A','B','C','D','E'].map(mk);
 for(const row of history)pending.set(row.pedido,JSON.stringify(makeEvent(row,'UPSERT')));
 globalThis.__sharePointFixtureRedis={
  set:async()=> 'OK',hlen:async(k)=>k.includes(':ack:')?acks.size:pending.size,
  hscan:async()=>{scanCount++;return ['0',[...pending].flat()]},
  hget:async(_k,id)=>pending.get(id)||null,
  eval:async(_script,count,...args)=>{if(count===2){const [,,id,raw,hash]=args;acks.set(id,hash);if(pending.get(id)===raw)pending.delete(id)}return 1}
 };
 const calls=[];
 try{
  const worker=new SharePointOutbox();
  globalThis.fetch=async(_url,opts)=>{
   const item=JSON.parse(opts.body);calls.push(item.pedido);
   const base={pedido:item.pedido,operacao:item.operacao,chave_evento:item.chave_evento};
   if(item.pedido==='A')return new Response(JSON.stringify({ok:false,escopo:'pedido',...base}),{status:422});
   if(item.pedido==='E')return new Response(null,{status:202});
   return new Response(JSON.stringify({ok:true,...base}),{status:200});
  };
  process.env.SHAREPOINT_UPSERT_READY='false';
  await worker.dispatch('https://example.invalid',()=>history);
  assert.equal(calls.length,0);assert.equal(pending.size,5);
  process.env.SHAREPOINT_UPSERT_READY='true';
  await worker.dispatch('https://example.invalid',()=>history);
  assert.deepEqual(calls,['A','B','C','D']);assert.deepEqual([...pending.keys()],['A','E']);assert.equal(acks.size,3);assert.equal(worker.deferred,1);
  await worker.dispatch('https://example.invalid',()=>history);
  assert.deepEqual(calls,['A','B','C','D','E']);assert.equal(pending.size,2);assert.ok(worker.retryAt);assert.equal(scanCount,1);
  await worker.dispatch('https://example.invalid',()=>history);
  assert.equal(calls.length,5);
 }finally{
  globalThis.fetch=oldFetch;delete globalThis.__sharePointFixtureRedis;
  if(oldReady===undefined)delete process.env.SHAREPOINT_UPSERT_READY;else process.env.SHAREPOINT_UPSERT_READY=oldReady;
 }
});

test('events are not sent when their current history is missing, provisional or ambiguous',()=>{
 const row={pedido:'545950928',caixa:'1669092518',separador_nome:'TESTE',itens:7,data:'2026-12-11T03:00:00.000Z',autor:'Sistema',observacoes:'Conferido'};
 const identity={pedido:row.pedido,operacao:'UPSERT',chave_evento:'old'};
 assert.equal(createSharePointHistoryGuard([])(identity),false);
 assert.equal(createSharePointHistoryGuard([{...row,pedidoPendente:true}])(identity),false);
 assert.equal(createSharePointHistoryGuard([row,{...row,caixa:'1669092519'}])(identity),false);
 assert.equal(createSharePointHistoryGuard([row])({...identity,operacao:'DELETE'}),false);
 assert.equal(createSharePointHistoryGuard([])({...identity,operacao:'DELETE'}),true);
 assert.equal(createSharePointHistoryGuard([row])(identity),false);
 const event=makeEvent(row,'UPSERT');
 assert.equal(createSharePointHistoryGuard([row])(event),true);
 assert.equal(createSharePointHistoryGuard([{...row,itens:8}])(event),false);
 assert.equal(createSharePointHistoryGuard([{...row,itens:0}])(event),false);
 assert.equal(createSharePointHistoryGuard([{...row,pedido:'',pedidoPendente:true}])({...event,operacao:'DELETE'}),false);
});

test('SharePoint homologation matrix keeps ambiguous and retryable responses in the outbox',()=>{
 const cases=[
  {name:'authentication',status:401,ack:null,confirmed:false,permanent:false},
  {name:'expired-credential',status:403,ack:{ok:false,escopo:'credencial'},confirmed:false,permanent:false},
  {name:'timeout',status:0,ack:null,confirmed:false,permanent:false},
  {name:'rate-limit',status:429,ack:{retryAfter:60},confirmed:false,permanent:false},
  {name:'server-error',status:503,ack:{ok:false},confirmed:false,permanent:false},
  {name:'ambiguous',status:202,ack:{received:true},confirmed:false,permanent:false},
  {name:'identity-confirmed',status:200,ack:{ok:true,...event},confirmed:true,permanent:false},
  {name:'explicit-order-rejection',status:422,ack:{ok:false,escopo:'pedido',...event},confirmed:false,permanent:true},
 ];
 for(const scenario of cases){
  const reason=scenario.status===200&&scenario.confirmed?null:checkSharePointAck(scenario.status,scenario.ack,event);
  if(scenario.confirmed)assert.equal(reason,null,scenario.name);
  else assert.notEqual(reason,null,scenario.name);
  assert.equal(isOrderRejection(scenario.status,scenario.ack,event),scenario.permanent,scenario.name);
 }
});
