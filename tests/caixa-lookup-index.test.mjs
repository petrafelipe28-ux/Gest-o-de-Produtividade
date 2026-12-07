import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const result=await build({entryPoints:['server/caixaLookupIndex.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {CaixaLookupIndex,caixaAliases}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const source=await readFile('server/db.ts','utf8');
const helpers=source.slice(source.indexOf('function normalizeClean'),source.indexOf('\nclass Database'));
const compiled=await build({stdin:{contents:helpers,loader:'ts'},format:'esm',write:false});
const {areCodesMatching}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const values=['123','CX-00123','PED-123','ABC123','000','00','PED-000','PED-','ABC','BOX-ABC','\u0002123\r',' 123 ','','CAIXA:42','PEDIDO_42','42'];
test('indexed lookup preserves legacy first-match semantics for aliases and placeholders',()=>{
 for(let offset=0;offset<values.length;offset++){
  const ordered=[...values.slice(offset),...values.slice(0,offset)];
  const rows=ordered.map((caixa,i)=>({caixa,pedido:ordered[(i+3)%ordered.length]}));
  const index=new CaixaLookupIndex();
  for(const code of [...values,'missing']){
   if(!code)continue;
   const clean=code.trim().toUpperCase();
   const expected=rows.find(c=>[c.caixa,c.pedido].some(v=>v.trim().toUpperCase()===clean||areCodesMatching(v,clean)));
   assert.equal(index.find(rows,code),expected,code);
  }
 }
});
test('replacement, deletion and an empty snapshot invalidate index',()=>{
 const index=new CaixaLookupIndex();const first={caixa:'1',pedido:'10'};
 assert.equal(index.find([first],'1'),first);
 const updated={caixa:'1',pedido:'20'};const rows=[updated];
 assert.equal(index.find(rows,'20'),updated);assert.equal(index.find(rows,'10'),undefined);
 assert.equal(index.find([],'1'),undefined);
});
test('repeated lookups do not rescan 25000 records',()=>{
 let reads=0;const rows=Array.from({length:25000},(_,i)=>({get caixa(){reads++;return String(i+1)},pedido:''}));
 const index=new CaixaLookupIndex();assert.equal(index.find(rows,'25000'),rows[24999]);const initial=reads;
 for(let i=0;i<100;i++)assert.equal(index.find(rows,'25000'),rows[24999]);
 assert.equal(reads,initial);
});

test('picking: aliases never omit a matching candidate from legacy comparisons',()=>{
 const codes=[...values,'1668187647','545657847','CX1668187647','PEDIDO-545657847','PEDIDO_00545657847'];
 for(const a of codes)for(const b of codes){
  if(!areCodesMatching(a,b))continue;
  const keys=new Set(caixaAliases(a));
  assert.ok(caixaAliases(b).some(k=>keys.has(k)),JSON.stringify([a,b]));
 }
});
