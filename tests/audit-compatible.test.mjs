import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build,transform} from 'esbuild';import * as XLSX from 'xlsx';import crypto from 'node:crypto';
const compiled=(await build({entryPoints:['server/workbookWorker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false})).outputFiles[0].text;
const {generateWorkbookIsolated}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('manual export preserves six sheets and 50000 boxes while HTTP thread remains available',async()=>{
 const data={lancamentos:[],separadores:[],supervisores:[],tempos_ociosos:[],caixas_base:Array.from({length:50000},(_,i)=>({caixa:String(i),pedido:'P'+i,itens:3}))};
 let ticks=0;const timer=setInterval(()=>ticks++,10);let buffer;const start=performance.now();try{buffer=await generateWorkbookIsolated(data);}finally{clearInterval(timer);}
 const workbook=XLSX.read(buffer,{type:'buffer'});assert.equal(workbook.SheetNames.length,6);assert.equal(XLSX.utils.sheet_to_json(workbook.Sheets['Base de Caixas Geral']).length,50000);assert.ok(ticks>5);console.log(JSON.stringify({manualExportMs:Math.round(performance.now()-start),heartbeats:ticks,boxes:50000}));
});
test('15 simultaneous downloads share one worker and next download uses a new snapshot',async()=>{
 const source=await readFile('server/db.ts','utf8');const a=source.indexOf('  public generateExcelDownload()');const b=source.indexOf('\n  public generateExcelBuffer',a);const method=source.slice(a,b);
 const code=(await transform(`export function make(generateWorkbookIsolated:any){return new class {manualExcelPromise=null;data={};reiniciosRecoveryBlocked=false;caixasBaseStatus={ready:true};requireLancamentosReady(){};hasIncompleteHistory(){return false};getCaixasBase(){return []};${method}}}`,{loader:'ts',format:'esm'})).code;
 const {make}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));let calls=0,finish;const db=make(()=>{calls++;return new Promise(r=>finish=r)});const pending=Array.from({length:15},()=>db.generateExcelDownload());assert.equal(calls,1);finish(Buffer.from('test'));await Promise.all(pending);const next=db.generateExcelDownload();assert.equal(calls,2);finish(Buffer.from('new'));await next;db.caixasBaseStatus.ready=false;assert.throws(()=>db.generateExcelDownload());
});
test('existing salted scrypt credentials retain original-password compatibility',async()=>{
 const source=await readFile('server/authSecurity.ts','utf8');const a=source.indexOf('export function verifyPassword(');const b=source.indexOf('\n/**',a);const code=(await transform('import crypto from "node:crypto";\n'+source.slice(a,b),{loader:'ts',format:'esm'})).code;
 const {verifyPassword}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));const salt='test-only-legacy-salt';const hash=crypto.scryptSync('Senha-Ficticia-Teste',salt,64).toString('hex');assert.equal(verifyPassword('Senha-Ficticia-Teste',hash,salt),true);assert.equal(verifyPassword('incorreta',hash,salt),false);assert.equal(verifyPassword('Senha-Ficticia-Teste','invalid',salt),false);
});

