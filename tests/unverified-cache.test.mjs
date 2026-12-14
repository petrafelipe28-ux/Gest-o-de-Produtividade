import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
const output=await build({entryPoints:['server/startup.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {OperationalRecoveryGate}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
const source=readFileSync('server/db.ts','utf8');
test('unverified cache is never silently certified as Firestore-validated',()=>{
 assert.match(source,/mode: 'unverified-cache'/);assert.match(source,/validated: false/);
 assert.match(source,/snapshotCount: this.data.caixas_base.length/);
});
test('a missing or failed operational recovery never releases the gate',async()=>{
 const gate=new OperationalRecoveryGate();assert.equal(gate.ready(),false);
 await gate.attempt(async()=>false);assert.equal(gate.ready(),false);
 await gate.attempt(async()=>{throw Error('offline')}).catch(()=>{});assert.equal(gate.ready(),false);
});
test('only a completed operational recovery releases the gate',async()=>{
 const gate=new OperationalRecoveryGate();await gate.attempt(async()=>true);assert.equal(gate.ready(),true);
});
