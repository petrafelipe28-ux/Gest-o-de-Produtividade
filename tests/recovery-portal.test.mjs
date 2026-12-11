import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const bundle=await build({entryPoints:['server/recoveryPortal.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {normalizeRecoveryCode,recordRecoveryScan,recoveryPortalHtml,RECOVERY_INBOX}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const op={id:'s1',nome:'Operador'},actor={id:'a1',name:'Supervisor'};
function redis(){const rows=new Map();return {rows,eval:async(script,n,key,id,payload)=>{assert.equal(n,1);assert.equal(key,RECOVERY_INBOX);assert.match(script,/PERSIST/);if(!rows.has(id))rows.set(id,payload);return rows.get(id);}}}
test('scan inbox is separate, durable and idempotent without confirming a launch',async()=>{
 const r=redis(),date=new Date('2026-12-11T15:00:00Z');
 const first=await recordRecoveryScan(r,'ABC1',op,actor,date);
 const retry=await recordRecoveryScan(r,'ABC1',op,actor,new Date('2026-12-11T16:00:00Z'));
 assert.deepEqual(first,retry);assert.equal(r.rows.size,1);assert.equal(first.status,'pending-verification');
 assert.equal(first.createdAt,date.toISOString());
 await assert.rejects(recordRecoveryScan(r,'ABC1',{id:'s2',nome:'Outro'},actor,date),e=>e.statusCode===409);
 assert.equal(r.rows.size,1);
});
test('invalid code and unavailable Redis fail closed',async()=>{
 assert.equal(normalizeRecoveryCode(' abc-1 '),'ABC-1');
 assert.throws(()=>normalizeRecoveryCode('<script>'));
 await assert.rejects(recordRecoveryScan(null,'ABC1',op,actor));
});
test('portal JS parses and never calls normal launch APIs',()=>{
 const page=recoveryPortalHtml();const script=page.match(/<script>([\s\S]*?)<\/script>/)[1];new vm.Script(script);
 assert.match(page,/provisórias/);assert.doesNotMatch(script,/\/api\/lancamentos/);
});
test('normal readiness stays closed; portal uses existing security and dedicated routes',()=>{
 const source=readFileSync('server.ts','utf8');
 assert.match(source,/!recoveryGate\.ready\(\).*db\.hasRecoveryAccess\(\)/);
 assert.match(source,/app\.use\('\/api', security\.middleware\)/);
 assert.match(source,/app\.post\('\/api\/recovery\/scan'/);
 const db=readFileSync('server/db.ts','utf8');
 assert.match(db,/this\.recoveryAccessReady=true;[\s\S]{0,220}return false;/);
});
