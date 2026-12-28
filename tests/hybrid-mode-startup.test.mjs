import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridMode.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {assertHybridOperationReady}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
test('hybrid mode is off by default and rejects unverified activation or misspellings',()=>{
 for(const value of [undefined,'','false'])assert.doesNotThrow(()=>assertHybridOperationReady({CD_HYBRID_ENABLED:value}));
 assert.throws(()=>assertHybridOperationReady({CD_HYBRID_ENABLED:'true'}),{code:'HYBRID_OPERATION_NOT_READY',statusCode:503});
 for(const value of ['TRUE','1','yes','typo'])assert.throws(()=>assertHybridOperationReady({CD_HYBRID_ENABLED:value}),{code:'HYBRID_CONFIGURATION_INVALID',statusCode:503});
});
test('the real startup checks the guard before choosing a backend',async()=>{
 const source=await readFile('server/db.ts','utf8'),start=source.indexOf('public async initialize('),guard=source.indexOf('assertHybridOperationReady();',start),backend=source.indexOf('if(firebasePrimaryTarget())',start);
 assert(start>=0&&guard>start&&guard<backend);
});
