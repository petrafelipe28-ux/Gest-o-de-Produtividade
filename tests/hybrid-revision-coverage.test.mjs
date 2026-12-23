import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['server/hybridRevisionCoverage.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {assertHybridRevisionCoverage,HYBRID_FIRESTORE_WRITE_PATHS}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
test('current uncovered Firestore writers prevent false historical certification',()=>{
 assert.ok(Object.values(HYBRID_FIRESTORE_WRITE_PATHS).some(x=>!x));
 assert.throws(()=>assertHybridRevisionCoverage(),/HYBRID_REVISION_COVERAGE_BLOCKED/);
});
test('no declared writers is not evidence of coverage',()=>{
 assert.throws(()=>assertHybridRevisionCoverage({}),/no_write_paths/);
});
test('full declared coverage is required',()=>{
 assert.throws(()=>assertHybridRevisionCoverage({confirmation:true,delete:false}),/delete/);
 assert.doesNotThrow(()=>assertHybridRevisionCoverage({confirmation:true,delete:true}));
});
