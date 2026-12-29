import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['server/hybridTransactionalRevision.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {prepareHybridRevisionBump}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const marker={version:1,revision:7,coversAllMutations:true,writerProtocol:'hybrid-transactional-v1'};
const setup=(value=marker)=>{const writes=[];return {writes,tx:{get:async()=>({exists:()=>value!==null,data:()=>value}),set:(ref,next)=>writes.push(next)}}};
test('stages one monotonic marker update in caller transaction',async()=>{
 const x=setup(),result=await prepareHybridRevisionBump(x.tx,'marker',{writerFenced:true,mutationStaged:true});
 assert.equal(result.revision,8);assert.deepEqual(x.writes,[result]);
});
test('no marker or unverified writer cannot initialize a false proof',async()=>{
 const x=setup(null);
 await assert.rejects(prepareHybridRevisionBump(x.tx,'marker',{writerFenced:true,mutationStaged:true}),/marker_not_initialized/);
 const y=setup();
 await assert.rejects(prepareHybridRevisionBump(y.tx,'marker',{writerFenced:false,mutationStaged:true}),/writer_or_mutation_unverified/);
 assert.equal(y.writes.length,0);
});
test('invalid marker and overflow are blocked without writing',async()=>{
 for(const markerValue of [{...marker,coversAllMutations:false},{...marker,revision:Number.MAX_SAFE_INTEGER},{...marker,writerProtocol:'legacy'}]){
  const x=setup(markerValue);
  await assert.rejects(prepareHybridRevisionBump(x.tx,'marker',{writerFenced:true,mutationStaged:true}),/invalid_marker/);
  assert.equal(x.writes.length,0);
 }
});
