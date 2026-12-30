import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';

test('Firestore-only interval exclusions read/write via durable repository, never Redis',async()=>{
 const source=await readFile('server/db.ts','utf8');
 const readStart=source.indexOf('  public async atualizarExclusoesIntervalos()');
 const writeStart=source.indexOf('  public async excluirIntervalosProdutividade(');
 const read=source.slice(readStart,source.indexOf('  constructor()',readStart));
 const write=source.slice(writeStart,source.indexOf('  public getPreviaExclusaoMetricasAntigas(',writeStart));
 assert.ok(read.includes('carregarExclusoesIntervalos()')&&write.includes('salvarExclusoesIntervalos(registros)'));
 assert.ok(read.includes('firestoreOnlyRequested()')&&write.includes('firestoreOnlyRequested()'));
 const code=`let legacyCalls=0;const firestoreOnlyRequested=()=>true;
 const getFirestoreDb=()=>({});
 const carregarExclusoesIntervalos=()=>{legacyCalls++;throw Error('legacy read')};
 const salvarExclusoesIntervalos=()=>{legacyCalls++;throw Error('legacy write')};
 const createFirestoreIntervalExclusionStore=()=>({});
 let saved=[];
 const createIntervalExclusionsRepository=()=>({
  load:async()=>({revision:0,rows:saved}),
  append:async(rows)=>{saved=[...saved,...rows];return {created:rows.length,snapshot:{revision:1,rows:saved}};}
 });
 class Database{
  data={supervisores:[{id:'adm',role:'administrador'}],separadores:[{id:'op'}]};
  intervalosExcluidos=new Set();
  getRelatorioHistoricoBipes(){return {separadores:[{operadorId:'op',intervalos:[{id:'INT1'}]}]};}
  ${read}
  ${write}
 }
 export {Database};
 export const calls=()=>legacyCalls;
 export const persisted=()=>saved;`;
 const compiled=await transform(code,{loader:'ts',format:'esm'});
 const api=await import('data:text/javascript;base64,'+Buffer.from(compiled.code).toString('base64'));
 const db=new api.Database();
 await db.atualizarExclusoesIntervalos();
 assert.equal(api.calls(),0);
 const result=await db.excluirIntervalosProdutividade({
  operadorId:'op',dataInicio:'2026-12-28',dataFim:'2026-12-30',administradorId:'adm'
 });
 assert.deepEqual(result,{quantidade:1});
 assert.equal(api.persisted().length,1);
 assert.equal(api.calls(),0);
 assert.ok(db.intervalosExcluidos.has(JSON.stringify(['op','INT1'])));
});
