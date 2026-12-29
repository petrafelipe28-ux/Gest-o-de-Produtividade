import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';

test('Firestore-only rejects interval exclusion reads and writes before legacy access', async()=>{
 const source=await readFile('server/db.ts','utf8');
 const readStart=source.indexOf('  public async atualizarExclusoesIntervalos()');
 const writeStart=source.indexOf('  public async excluirIntervalosProdutividade(');
 const read=source.slice(readStart,source.indexOf('  constructor()',readStart));
 const write=source.slice(writeStart,source.indexOf('  public getPreviaExclusaoMetricasAntigas(',writeStart));
 assert.ok(read.includes('carregarExclusoesIntervalos()')&&write.includes('salvarExclusoesIntervalos(registros)'));
 const code=`let legacyCalls=0; const firestoreOnlyRequested=()=>true;
 const carregarExclusoesIntervalos=()=>{legacyCalls++;throw Error('legacy read')};
 const salvarExclusoesIntervalos=()=>{legacyCalls++;throw Error('legacy write')};
 class Database { ${read} ${write} }
 export {Database}; export const calls=()=>legacyCalls;`;
 const output=await transform(code,{loader:'ts',format:'esm'});
 const api=await import('data:text/javascript;base64,'+Buffer.from(output.code).toString('base64'));
 const db=new api.Database();
 await assert.rejects(db.atualizarExclusoesIntervalos(),{code:'FIRESTORE_ONLY_INTERVAL_EXCLUSIONS_NOT_READY'});
 await assert.rejects(db.excluirIntervalosProdutividade({}),{code:'FIRESTORE_ONLY_INTERVAL_EXCLUSIONS_NOT_READY'});
 assert.equal(api.calls(),0);
});
