import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';

test('edit routes forward asynchronous conflicts and do not publish success',async()=>{
 const source=await readFile('server.ts','utf8');
 const single=source.slice(source.indexOf("app.put('/api/lancamentos/:id'"),source.indexOf("app.post('/api/lancamentos/bulk-delete'"));
 const bulk=source.slice(source.indexOf("app.post('/api/lancamentos/bulk-update'"),source.indexOf("app.delete('/api/lancamentos/:id'"));
 const code=`const routes=[]; let published=0;
 const app={put:(path,handler)=>routes.push(handler),post:(path,handler)=>routes.push(handler)};
 const failure=Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{statusCode:409});
 const db={updateLancamento:async()=>{throw failure},bulkUpdateLancamentos:async()=>{throw failure}};
 const invalidateCache=()=>published++; const broadcastSSE=()=>published++;
 ${single}\n${bulk}\nexport {routes,failure}; export const publications=()=>published;`;
 const output=await transform(code,{loader:'ts',format:'esm'});
 const api=await import('data:text/javascript;base64,'+Buffer.from(output.code).toString('base64'));
 assert.equal(api.routes.length,2);
 for(const handler of api.routes){
  let forwarded;
  await handler({params:{id:'l1'},body:{ids:['l1'],updates:{}}},{json(){throw Error('unexpected success');}},error=>{forwarded=error});
  assert.equal(forwarded,api.failure);
  assert.equal(forwarded.statusCode,409);
 }
 assert.equal(api.publications(),0);
});
