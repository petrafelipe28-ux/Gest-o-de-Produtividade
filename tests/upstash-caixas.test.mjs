import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdir,writeFile,rm} from 'node:fs/promises';
const directory=new URL('./.upstash-test-build/',import.meta.url);
await mkdir(directory,{recursive:true});
after(()=>rm(directory,{recursive:true,force:true}));
const result=await build({entryPoints:['server/caixasUpstashCache.ts'],bundle:true,platform:'node',format:'esm',write:false});
const file=new URL('cache.mjs',directory);await writeFile(file,result.outputFiles[0].text);
const {readCaixasSnapshot,publishCaixasSnapshot,CAIXAS_DURABLE_KEY}=await import(file.href);

test('base vazia confirmada é válida; metadados ausentes e registros truncados são rejeitados',async()=>{
  let values={__revision:'1:token',__count:'0'};
  const client={hmget:async(_key,...fields)=>fields.map(k=>values[k]??null),hscan:async()=>['0',Object.entries(values).filter(([k])=>k.startsWith('box:')).flat()]};
  assert.deepEqual(await readCaixasSnapshot(client),{revision:'1:token',items:[]});
  values={__revision:'1:token',__count:'1'};
  assert.equal((await readCaixasSnapshot(client)).complete,false);
  values={__revision:'1:token',__count:'1','box:NEW':'{"id":"OTHER","caixa":"NEW"}'};
  assert.equal((await readCaixasSnapshot(client)).complete,false);
  values={__revision:'1:token',__count:'1','box:NEW':'corrompido'};
  assert.equal((await readCaixasSnapshot(client)).complete,false);
});

test('falha montando nova cópia não publica nem altera a base que já está válida',async()=>{
  const touched=[];let published=false;let deleted;
  const client={hset:async key=>{touched.push(key);if(touched.length===2)throw Error('quota');},expire:async()=>{},
    eval:async()=>{published=true;return 1;},del:async key=>{deleted=key;}};
  await assert.rejects(publishCaixasSnapshot(client,{revision:'2:new',items:[{id:'NEW',caixa:'NEW'}]},'1:old'),/quota/);
  assert.equal(published,false);
  assert.ok(touched.every(key=>key.startsWith(`${CAIXAS_DURABLE_KEY}:staging:`)));
  assert.equal(deleted,touched[0]);
});

test('montagem limita tamanho dos comandos e passa a versão anterior para publicação condicional',async()=>{
  const batches=[];let expiry;let invocation;
  const client={hset:async(...args)=>batches.push(args),expire:async(...args)=>{expiry=args;},
    eval:async(...args)=>{invocation=args;return 0;},del:async()=>{}};
  const items=Array.from({length:250},(_,i)=>({id:String(i),caixa:String(i)}));
  assert.equal(await publishCaixasSnapshot(client,{revision:'2:new',items},'1:old'),false);
  assert.equal(batches.length,4);
  assert.ok(batches.slice(1).every(args=>(args.length-1)/2<=100));
  assert.notEqual(expiry[0],CAIXAS_DURABLE_KEY);
  assert.equal(invocation[1],2);
  assert.equal(invocation[2],CAIXAS_DURABLE_KEY);
  assert.equal(invocation.at(-1),'1:old');
});

test('snapshot rejeita revisão concorrente e tolera repetições HSCAN',async()=>{
 let revision='1:token',calls=0;
 const client={hmget:async()=>[revision,'2'],hscan:async(_key,cursor,...args)=>{
  assert.deepEqual(args,['MATCH','box:*','COUNT',512]);calls++;
  return cursor==='0'?['1',['box:A','{"id":"A","caixa":"A"}']]:['0',['box:A','{"id":"A","caixa":"A"}','box:B','{"id":"B","caixa":"B"}']];
 }};
 assert.equal((await readCaixasSnapshot(client)).items.length,2);assert.equal(calls,2);
 const scan=client.hscan;client.hscan=async(...args)=>{const result=await scan(...args);revision='2:token';return result;};
 assert.equal((await readCaixasSnapshot(client)).complete,false);
});
