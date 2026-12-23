import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
const built=await build({entryPoints:['server/hybridRedisCanonicalSource.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'redis-mock',setup(b){b.onLoad({filter:/server[\\/]redis\.ts$/},()=>({loader:'js',contents:'export function getRedisClient(){return null}'}));}}]});
const {readCanonicalRedisHistory}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
function fixture(rows=[{id:'a',data:'2026-12-01'}]){
 const raw=JSON.stringify(rows),digest=createHash('sha256').update(raw).digest('hex');
 const key='upstash:lancamentos:month:2026-12:'+digest;
 const manifest=JSON.stringify({version:1,parts:[{month:'2026-12',key,count:rows.length}]});
 const map=new Map([['upstash:lancamentos:months:v1',manifest],[key,raw]]);
 const reads=[];return {map,reads,port:{get:async k=>{reads.push(k);return map.get(k)??null}}};
}
test('reads verified canonical partition without any mutation',async()=>{
 const f=fixture();const r=await readCanonicalRedisHistory(f.port);
 assert.equal(r.count,1);assert.equal(r.completeCanonicalPartitions,true);assert.equal(r.completeHistoricalDatabase,false);
 assert.deepEqual(f.reads,['upstash:lancamentos:months:v1',[...f.map.keys()][1],'upstash:lancamentos:months:v1']);
});
test('missing partition, altered content and concurrent manifest fail closed',async()=>{
 const f=fixture();f.map.delete([...f.map.keys()][1]);await assert.rejects(readCanonicalRedisHistory(f.port),/missing_partition/);
 const g=fixture();g.map.set([...g.map.keys()][1],JSON.stringify([{id:'z',data:'2026-12-01'}]));await assert.rejects(readCanonicalRedisHistory(g.port),/digest_mismatch/);
 const h=fixture();let calls=0;await assert.rejects(readCanonicalRedisHistory({get:async k=>{if(k==='upstash:lancamentos:months:v1'&&++calls===2)return '{}';return h.map.get(k)??null;}}),/manifest_changed/);
});
test('duplicate IDs and missing authoritative manifest fail closed',async()=>{
 const f=fixture([{id:'a',data:'2026-12-01'},{id:'a',data:'2026-12-01'}]);await assert.rejects(readCanonicalRedisHistory(f.port),/duplicate_row/);
 await assert.rejects(readCanonicalRedisHistory({get:async()=>null}),/manifest_missing/);
});

test('rejects unsorted rows, cross-partition dates and untrusted manifest counts',async()=>{
 const unsorted=fixture([{id:'b',data:'2026-12-01'},{id:'a',data:'2026-12-01'}]);
 await assert.rejects(readCanonicalRedisHistory(unsorted.port),/invalid_or_duplicate_row/);
 const wrongMonth=fixture([{id:'a',data:'2026-11-01'}]);
 await assert.rejects(readCanonicalRedisHistory(wrongMonth.port),/invalid_or_duplicate_row/);
 const wrongCount=fixture();const key=[...wrongCount.map.keys()][1];
 wrongCount.map.set('upstash:lancamentos:months:v1',JSON.stringify({version:1,parts:[{month:'2026-12',key,count:2}]}));
 await assert.rejects(readCanonicalRedisHistory(wrongCount.port),/partition_count_mismatch/);
});
