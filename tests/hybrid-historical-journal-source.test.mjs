import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
const compiled=await build({entryPoints:['server/hybridHistoricalJournalSource.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'redis-audit-mock',setup(b){b.onLoad({filter:/server[\\/]redis\.ts$/},()=>({loader:'js',contents:'export async function auditHistoricalContingencyJournal(){return globalThis.__hybridJournalAudit();}'}));}}]});
const {readHistoricalJournalRows}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const receipt=(rows,removedRows=[])=>({fingerprint:'f',response:{ok:true},tempos:[],rows,removedRows});
test('reads real adapter contract, sorts rows and never claims full history',async()=>{
 globalThis.__hybridJournalAudit=async()=>({complete:true,revision:'243',receipts:[{key:'r:a',receipt:receipt([{id:'b'}])},{key:'r:b',receipt:receipt([{id:'a'}])}]});
 const x=await readHistoricalJournalRows();
 assert.deepEqual(x.rows.map(r=>r.id),['a','b']);
 assert.equal(x.completeJournal,true);assert.equal(x.completeHistoricalDatabase,false);
 assert.equal(x.receiptCount,2);assert.equal(x.revision,'243');
});
test('historical removal suppresses removed rows',async()=>{
 globalThis.__hybridJournalAudit=async()=>({complete:true,revision:'244',receipts:[{key:'r:a',receipt:receipt([{id:'a'},{id:'b'}],[{id:'a'}])}]});
 assert.deepEqual((await readHistoricalJournalRows()).rows.map(r=>r.id),['b']);
});
test('conflicting journal rows and incomplete scan fail closed',async()=>{
 globalThis.__hybridJournalAudit=async()=>({complete:true,revision:'245',receipts:[{key:'r:a',receipt:receipt([{id:'a',v:1}])},{key:'r:b',receipt:receipt([{id:'a',v:2}])}]});
 await assert.rejects(readHistoricalJournalRows(),/conflicting_journal_rows/);
 globalThis.__hybridJournalAudit=async()=>({complete:false,revision:'245',receipts:[]});
 await assert.rejects(readHistoricalJournalRows(),/journal_incomplete/);
});
test('source has no runtime cutover or database write operations',async()=>{
 const src=await readFile(new URL('../server/hybridHistoricalJournalSource.ts',import.meta.url),'utf8');
 assert.doesNotMatch(src,/commitContingencia|saveDatabaseStateToUpstash|activateHybridBoundary|runTransaction/);
});
