import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=(await build({entryPoints:['server/launchSummary.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {summarizeLaunches}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('contador usa total completo e dia de São Paulo',()=>{
 const rows=Array.from({length:401},()=>({data:'2026-11-06T12:00:00Z'}));
 rows.push({data:'2026-11-07T02:59:59Z'},{data:'2026-11-07T03:00:00Z'},{data:'inválida'});
 assert.equal(summarizeLaunches(rows,new Date('2026-11-06T23:00:00Z')).totalHoje,402);
});
