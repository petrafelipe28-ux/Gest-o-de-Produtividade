import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['src/utils/queryCache.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {QueryCache}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('ranking reuses simultaneous and recent queries',async()=>{
 const cache=new QueryCache();let calls=0,finish;const loader=()=>{calls++;return new Promise(r=>finish=r);};
 const a=cache.get('today',loader),b=cache.get('today',loader);assert.equal(a,b);await Promise.resolve();finish({total:401});
 await a;assert.deepEqual(await cache.get('today',loader),{total:401});assert.equal(calls,1);
});
test('failed query can be retried and a different filter has a separate result',async()=>{
 const cache=new QueryCache();await assert.rejects(cache.get('a',async()=>{throw Error('offline');}));
 assert.equal(await cache.get('a',async()=>1),1);assert.equal(await cache.get('b',async()=>2),2);
});
test('expiry refreshes data and capacity limits memory',async()=>{
 const cache=new QueryCache(10,2);const real=Date.now;let now=0;Date.now=()=>now;
 try{assert.equal(await cache.get('a',async()=>1),1);now=11;assert.equal(await cache.get('a',async()=>2),2);await cache.get('b',async()=>3);await cache.get('c',async()=>4);assert.equal(await cache.get('a',async()=>5),5);}finally{Date.now=real;}
});
test('peek exposes only a completed unexpired result, never an in-flight value',async()=>{
 const cache=new QueryCache(10);const real=Date.now;let now=0,resolve;
 Date.now=()=>now;
 try {
  const pending=cache.get('today',()=>new Promise(r=>resolve=r));
  await Promise.resolve();assert.equal(cache.peek('today'),undefined);
  resolve({items:[{nome:'Operador'}],total:42});await pending;
  assert.equal(cache.peek('today').total,42);
  assert.equal(cache.peek('yesterday'),undefined);
  now=11;assert.equal(cache.peek('today'),undefined);
 } finally {Date.now=real;}
});
test('failed prefetch cannot appear as an empty completed ranking',async()=>{
 const cache=new QueryCache();
 await assert.rejects(cache.get('today',async()=>{throw Error('503');}));
 assert.equal(cache.peek('today'),undefined);
 assert.deepEqual(await cache.get('today',async()=>({items:[],total:0})),{items:[],total:0});
});
