import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['server/sharepointContract.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {checkSharePointAck}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const event={pedido:'123456789',operacao:'UPSERT',chave_evento:'fixture'};
test('só confirma gravação após resposta de sucesso com identidade e operação exatas',()=>{
  assert.equal(checkSharePointAck(200,{ok:true,...event},event),null);
  assert.notEqual(checkSharePointAck(202,{ok:true,...event},event),null);
  assert.notEqual(checkSharePointAck(500,{ok:true,...event},event),null);
  assert.notEqual(checkSharePointAck(200,null,event),null);
  for(const body of [{ok:false,...event},{ok:true,...event,pedido:'outro'},{ok:true,...event,operacao:'DELETE'},{ok:true,...event,chave_evento:'outro'}])assert.notEqual(checkSharePointAck(200,body,event),null);
});
