import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['server/redisPrimaryCaixas.ts'],bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const box=(caixa='100',pedido='order',extra={})=>({id:'cx_'+caixa,caixa,pedido,itens:7,data_captacao:'2026-12-14T15:00:00.000Z',...extra});
function reader(items,extra={}){let calls=0;return {hmget:async()=>{calls++;return ['new',String(items.length),'official','1'];},hlen:async()=>items.length+5,hscan:async()=>['0',items.flatMap(row=>['box:'+row.caixa,JSON.stringify(row)])],...extra};}
test('overlay is additive, preserves original references and supports multiple boxes per order',()=>{
 const a=box(),b=box('101');const result=api.mergePrimaryCaixas([a],[b]);assert.equal(result.length,2);assert.equal(result[0],a);assert.equal(a.itens,7);
 assert.equal(api.mergePrimaryCaixas([a],[{...a}]).length,1);
});
test('conflicting quantity, order or document ID blocks instead of replacing historical data',()=>{
 const a=box();for(const candidate of [box('100','other'),box('100','order',{itens:9}),box('101','other',{id:a.id})])assert.throws(()=>api.mergePrimaryCaixas([a],[candidate]),{code:'CAIXA_CONFLICT'});
});
test('bounded HSCAN reloads durable overlay and rejects malformed or incomplete state',async()=>{
 const items=[box(),box('101')];assert.deepEqual((await api.loadPrimaryCaixas(reader(items))).items,items);
 await assert.rejects(api.loadPrimaryCaixas(reader(items,{hlen:async()=>8})),{code:'PRIMARY_INCOMPLETE'});
 await assert.rejects(api.loadPrimaryCaixas(reader(items,{hscan:async()=>['0',['box:100','broken']]})),SyntaxError);
});
test('changed revision during recovery is refused, no partial snapshot is returned',async()=>{
 let n=0;const client=reader([box()],{hmget:async()=>[++n>1?'changed':'new','1','official','1']});
 await assert.rejects(api.loadPrimaryCaixas(client),{code:'CONCURRENT_IMPORT'});
});
test('lost acknowledgement is safely replayed with the same fingerprint and original actor',async()=>{
 const receipts=new Map();let writes=0,lost=true;
 const client={eval:async(_script,_n,_base,_overlay,_journal,fingerprint,_source,_expected,_rows,raw)=>{
  if(receipts.has(fingerprint))return ['replay',receipts.get(fingerprint)];receipts.set(fingerprint,raw);writes++;if(lost){lost=false;throw Error('response lost');}return ['committed',raw];
 }};
 await assert.rejects(api.commitPrimaryCaixas(client,'official','',[box()],'manager1'),/response lost/);
 const replay=await api.commitPrimaryCaixas(client,'official','',[box('100','order',{updatedAt:'2026-12-15T00:00:00Z'})],'manager2');
 assert.equal(replay.replayed,true);assert.equal(writes,1);assert.equal(JSON.parse([...receipts.values()][0]).actorId,'manager1');
});
test('validation and oversized import fail before any Redis command',async()=>{
 let calls=0;const client={eval:async()=>{calls++;}};
 await assert.rejects(api.commitPrimaryCaixas(client,'official','',[box('100','order',{itens:0})],'manager'),{code:'INVALID_CAIXA'});
 await assert.rejects(api.commitPrimaryCaixas(client,'official','',Array.from({length:2001},(_,i)=>box(String(i))),'manager'),{code:'IMPORT_TOO_LARGE'});assert.equal(calls,0);
});
test('only authorized additive import routes are admitted; destructive and credential routes remain closed',()=>{
 assert.equal(api.redisPrimaryWriteAllowed('POST','/caixas_base/import/'),true);assert.equal(api.redisPrimaryWriteAllowed('DELETE','/caixas_base'),false);assert.equal(api.redisPrimaryWriteAllowed('POST','/network-storage/restore'),false);assert.equal(api.redisPrimaryWriteAllowed('PUT','/caixas_base/100'),false);
});

test('pending primary journal prevents an implicit switch to Firestore before any recovery',async()=>{
 await api.assertPrimaryModeCompatible(null,{REDIS_PRIMARY_TEMPORARY:'true'});
 await assert.rejects(api.assertPrimaryModeCompatible({hget:async()=> 'revision'},{REDIS_PRIMARY_TEMPORARY:'false'}),{code:'REDIS_PRIMARY_PENDING_CHANGES'});
 await api.assertPrimaryModeCompatible({hget:async()=>null},{REDIS_PRIMARY_TEMPORARY:'false'});
});

test('undated durable box recovers and merges idempotently',async()=>{const row=box('1672211751','546759123',{itens:10,data_captacao:undefined});const recovered=(await api.loadPrimaryCaixas(reader([row]))).items[0];assert.equal(recovered.data_captacao,undefined);assert.equal(recovered.itens,10);assert.equal(api.mergePrimaryCaixas([recovered],[row]).length,1);assert.equal(api.sameCaixa(recovered,{...row,data_captacao:'2026-12-01'}),false);});
