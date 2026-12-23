import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// The real coverage module remains blocked. For protocol tests only, substitute
// a controllable coverage result so the future enabled branch can be exercised.
const built=await build({entryPoints:['server/hybridMutationRevision.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'isolated-cloud',setup(b){
 b.onResolve({filter:/^\.\/firestoreBudget$/},()=>({path:'budget',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/migrationAuthority$/},()=>({path:'authority',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/hybridRevisionCoverage$/},()=>({path:'coverage',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'js',contents:args.path==='budget'?"export const doc=(_db,...parts)=>parts.join('/');":args.path==='authority'?"export const firebasePrimaryTarget=()=>globalThis.__hybridTest.fenced;":"export const assertHybridRevisionCoverage=()=>{if(!globalThis.__hybridTest.coverage)throw Error('HYBRID_REVISION_COVERAGE_BLOCKED');};"}));
}}]});
const {readHybridMutationRevision,applyHybridMutationRevision}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const previous=process.env.CD_HYBRID_REVISION_WRITER_ENABLED;
after(()=>{if(previous===undefined)delete process.env.CD_HYBRID_REVISION_WRITER_ENABLED;else process.env.CD_HYBRID_REVISION_WRITER_ENABLED=previous;delete globalThis.__hybridTest;});
const marker={version:1,revision:7,coversAllMutations:true,writerProtocol:'hybrid-transactional-v1'};
function fixture(initial=marker){
 let revision=0,docs=new Map([['config/hybrid_firestore_revision_v1',structuredClone(initial)]]);
 return {get:key=>docs.get(key),run:async(update)=>{
  for(let attempt=0;attempt<8;attempt++){
   const seen=revision,pending=[];let wrote=false;
   const tx={get:async ref=>{if(wrote)throw Error('read_after_write');const v=docs.get(ref);return {exists:()=>v!==undefined,data:()=>structuredClone(v)};},set:(ref,value)=>{wrote=true;pending.push([ref,structuredClone(value)]);}};
   const result=await update(tx);if(revision!==seen)continue;
   for(const [ref,value] of pending)docs.set(ref,value);if(pending.length)revision++;return result;
  }throw Error('retry_exhausted');
 }};
}
test('disabled mode leaves the current transaction unchanged',async()=>{
 delete process.env.CD_HYBRID_REVISION_WRITER_ENABLED;globalThis.__hybridTest={coverage:false,fenced:false};
 const f=fixture();await f.run(async tx=>{const state=await readHybridMutationRevision(tx,{});tx.set('lancamentos/a',{id:'a'});await applyHybridMutationRevision(tx,state);});
 assert.equal(f.get('config/hybrid_firestore_revision_v1').revision,7);
});
test('incomplete coverage or missing writer fence blocks before mutation',async()=>{
 process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';const f=fixture();
 for(const state of [{coverage:false,fenced:true},{coverage:true,fenced:false}]){
  globalThis.__hybridTest=state;
  await assert.rejects(f.run(async tx=>{const prepared=await readHybridMutationRevision(tx,{});tx.set('lancamentos/a',{id:'a'});await applyHybridMutationRevision(tx,prepared);}),/BLOCKED|UNFENCED/);
  assert.equal(f.get('lancamentos/a'),undefined);assert.equal(f.get('config/hybrid_firestore_revision_v1').revision,7);
 }
});
test('invalid marker aborts staged business writes',async()=>{
 globalThis.__hybridTest={coverage:true,fenced:true};process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';
 const f=fixture({...marker,coversAllMutations:false});
 await assert.rejects(f.run(async tx=>{const state=await readHybridMutationRevision(tx,{});tx.set('lancamentos/a',{id:'a'});await applyHybridMutationRevision(tx,state);}),/invalid_marker/);
 assert.equal(f.get('lancamentos/a'),undefined);
});
test('concurrent transactions retry and commit distinct revisions with each mutation',async()=>{
 globalThis.__hybridTest={coverage:true,fenced:true};process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';const f=fixture();
 let entered=0,release;const barrier=new Promise(resolve=>release=resolve);
 const write=id=>f.run(async tx=>{const state=await readHybridMutationRevision(tx,{});if(++entered===2)release();if(entered<=2)await barrier;tx.set('lancamentos/'+id,{id});await applyHybridMutationRevision(tx,state);});
 await Promise.all([write('a'),write('b')]);
 assert.equal(f.get('config/hybrid_firestore_revision_v1').revision,9);assert.deepEqual(f.get('lancamentos/a'),{id:'a'});assert.deepEqual(f.get('lancamentos/b'),{id:'b'});assert.ok(entered>=3);
});
