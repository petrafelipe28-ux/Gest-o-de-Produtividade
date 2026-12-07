import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
const source=await readFile('server/db.ts','utf8');
const helpers=source.slice(source.indexOf('function normalizeClean'),source.indexOf('\nclass Database'));
const compiled=await build({stdin:{contents:helpers,loader:'ts'},format:'esm',write:false});
const {areCodesMatching:match}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const built=await build({entryPoints:['server/launchIndex.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {LaunchIndex,BoxStatsIndex}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const codes=['123','00123','CX-00123','PED-123','ABC123','000','00','PED-000','PED-','ABC','BOX-ABC','\u0002123\r',' 123 ','','CAIXA:42','PEDIDO_42','42','1668187647','545657847','CX1668187647','PEDIDO-545657847','PEDIDO_00545657847'];
const legacy=(rows,caixa,pedido,kc,kp)=>rows.find(l=>{const lc=l.caixa.trim().toUpperCase(),lp=l.pedido?l.pedido.trim().toUpperCase():'';return match(caixa,lc)||(kc&&match(kc,lc))||(pedido&&match(pedido,lp))||(kp&&match(kp,lp))||match(caixa,lp)||(pedido&&match(pedido,lc))||(kc&&match(kc,lp))||(kp&&match(kp,lc));});
test('first duplicate remains identical to original directional predicate',()=>{
 for(let i=0;i<codes.length;i++){const rows=codes.map((_,j)=>({id:String(j),caixa:codes[(i+j)%codes.length],pedido:codes[(i+j+3)%codes.length],data:'2026-12-07T12:00:00Z'}));const index=new LaunchIndex();for(const caixa of codes)for(const pedido of codes){const kc=codes[(i+3)%codes.length],kp=codes[(i+4)%codes.length];assert.equal(index.duplicate(rows,caixa,pedido,kc,kp,match),legacy(rows,caixa,pedido,kc,kp));}}
});
test('append, deletion, replacement and invalidation',()=>{const index=new LaunchIndex();let rows=[{caixa:'123',pedido:'456',data:'2026-12-07T12:00:00Z'}];assert.equal(index.duplicate(rows,'123','',undefined,undefined,match),rows[0]);const next={caixa:'789',pedido:'111',data:'2026-12-07T13:00:00Z'};rows.push(next);assert.equal(index.ordered(rows)[0],next);assert.equal(index.duplicate(rows,'789','',undefined,undefined,match),next);rows=rows.slice(0,1);assert.equal(index.duplicate(rows,'789','',undefined,undefined,match),undefined);rows[0].caixa='999';index.invalidate();assert.equal(index.duplicate(rows,'123','',undefined,undefined,match),undefined);assert.equal(index.duplicate(rows,'999','',undefined,undefined,match),rows[0]);});
test('box statistics preserve multiplicity and revision',()=>{const index=new BoxStatsIndex(),rows=[{caixa:' A '},{caixa:'A'},{caixa:'B'}];assert.equal(index.count(rows,1,new Set(['A'])),2);assert.equal(index.count(rows,1,new Set(['B'])),1);rows[1].caixa='C';assert.equal(index.count(rows,2,new Set(['A'])),1);});
