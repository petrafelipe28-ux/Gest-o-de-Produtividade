import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['src/utils/singleFlight.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {SingleFlight}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('simultaneous reads of the same box share work, distinct boxes remain parallel',async()=>{
 const f=new SingleFlight();let calls=0,resolve;
 const a=f.run('a',()=>{calls++;return new Promise(r=>resolve=r)});
 assert.equal(a,f.run('a',async()=>{throw Error('duplicate call')}));
 assert.equal(await f.run('b',async()=>2),2);resolve(1);
 assert.equal(await a,1);assert.equal(calls,1);
});
test('a completed result is not reused after a possible external launch',async()=>{
 const f=new SingleFlight();assert.equal(await f.run('box',async()=>false),false);
 assert.equal(await f.run('box',async()=>true),true);
});
test('failed lookup remains retryable and does not become a not-found result',async()=>{
 const f=new SingleFlight();await assert.rejects(f.run('box',async()=>{throw Error('503')}),/503/);
 assert.deepEqual(await f.run('box',async()=>({found:true})),{found:true});
});
