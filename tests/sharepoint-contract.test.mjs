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
