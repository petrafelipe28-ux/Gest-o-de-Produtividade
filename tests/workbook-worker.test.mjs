import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdir,rm,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import * as XLSX from 'xlsx';
const dir=path.resolve('tests/.workbook-worker');await mkdir(dir,{recursive:true});
after(()=>rm(dir,{recursive:true,force:true}));
await build({entryPoints:['server/workbookWorker.ts'],outfile:path.join(dir,'worker.mjs'),bundle:true,platform:'node',format:'esm',packages:'external'});
const {writeWorkbookIsolated}=await import(pathToFileURL(path.join(dir,'worker.mjs')).href);
const data={lancamentos:[{id:'l1',data:'2026-11-11T12:00:00Z',caixa:'CX1',pedido:'P1',itens:6,separador_id:'s1',separador_nome:'Operador'}],separadores:[{id:'s1',nome:'Operador',ativo:true}],supervisores:[],caixas_base:[{caixa:'CX1',pedido:'P1',itens:6}],tempos_ociosos:[]};
test('worker preserves all six sheets and real launch/base values',async()=>{
 const file=path.join(dir,'small.xlsx');await writeWorkbookIsolated(data,[file]);
 const wb=XLSX.read(await readFile(file),{type:'buffer'});
 assert.deepEqual(wb.SheetNames,['Lançamentos Bipados','Resumo Produtividade','Base de Caixas Geral','Equipe Separadores','Supervisores','Tempo Ocioso e Almoço']);
 assert.equal(XLSX.utils.sheet_to_json(wb.Sheets['Lançamentos Bipados'])[0].Itens,6);
 assert.equal(XLSX.utils.sheet_to_json(wb.Sheets['Resumo Produtividade'])[0]['Total de Caixas Bipadas'],1);
});
test('30000 boxes are exported while the main event loop remains responsive',async()=>{
 const file=path.join(dir,'large.xlsx');const boxes=Array.from({length:30000},(_,i)=>({caixa:String(i),pedido:`P${i}`,itens:6,data_captacao:'2026-11-11T12:00:00Z'}));
 let ticks=0;const timer=setInterval(()=>ticks++,10);const start=performance.now();
 try { await writeWorkbookIsolated({...data,caixas_base:boxes},[file]); } finally {clearInterval(timer);}
 assert.ok(ticks>=5,`event loop heartbeats: ${ticks}`);
 const wb=XLSX.read(await readFile(file),{type:'buffer'});
 assert.equal(XLSX.utils.sheet_to_json(wb.Sheets['Base de Caixas Geral']).length,30000);
 console.log(JSON.stringify({exportMs:Math.round(performance.now()-start),heartbeats:ticks}));
});
test('unavailable destination reports a failure rather than success',async()=>{
 await assert.rejects(writeWorkbookIsolated(data,[path.join(dir,'missing','out.xlsx')]),/ENOENT/);
});
