import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridPaginatedSnapshot.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {loadCompleteHybridPages}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
function fixture(){
 let revision='r1',reads=0;
 const pages=new Map([[null,{rows:[{id:'a'}],nextCursor:'a'}],['a',{rows:[{id:'b'}],nextCursor:null}]]);
 return {pages,change:v=>revision=v,source:{
  revision:async()=>{reads++;return revision;},
  page:async(cursor)=>pages.get(cursor)
 },reads:()=>reads};
}
test('collects every page and fences with final revision',async()=>{
 const x=fixture(),result=await loadCompleteHybridPages(x.source,{pageSize:1});
 assert.deepEqual(result.rows.map(x=>x.id),['a','b']);assert.equal(result.complete,true);
 assert.equal(result.revision,'r1');assert.equal(x.reads(),6);
});
test('source mutation during pagination blocks partial recovery',async()=>{
 const x=fixture(),old=x.source.page;
 x.source.page=async(cursor)=>{const result=await old(cursor);if(cursor==='a')x.change('r2');return result;};
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/source_changed_between_pages/);
});
test('duplicate IDs across pages are rejected',async()=>{
 const x=fixture();x.pages.set('a',{rows:[{id:'a'}],nextCursor:null});
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/duplicate_or_invalid_id/);
});
test('pagination cycles and empty continuation are rejected',async()=>{
 const x=fixture();x.pages.set('a',{rows:[{id:'b'}],nextCursor:'a'});
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/pagination_cycle/);
 const y=fixture();y.pages.set('a',{rows:[],nextCursor:'b'});
 await assert.rejects(loadCompleteHybridPages(y.source,{pageSize:1}),/pagination_cycle/);
});
test('page limit and oversized pages block incomplete snapshots',async()=>{
 const x=fixture();
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1,maxPages:1}),/page_limit_exceeded/);
 const y=fixture();y.pages.set(null,{rows:[{id:'a'},{id:'b'}],nextCursor:null});
 await assert.rejects(loadCompleteHybridPages(y.source,{pageSize:1}),/invalid_page/);
});
test('source outage propagates without returning partial rows',async()=>{
 const x=fixture();x.source.page=async()=>{throw Error('read unavailable');};
 await assert.rejects(loadCompleteHybridPages(x.source),/read unavailable/);
});

test('trusted full-source digest is preserved for restart verification',async()=>{
 const x=fixture();const expected='a'.repeat(64);
 x.source.digest=async()=>expected;
 const snapshot=await loadCompleteHybridPages(x.source,{pageSize:1});
 assert.equal(snapshot.digest,expected);
});
test('digest mutation with unchanged revision fails closed',async()=>{
 const x=fixture();let digest='a'.repeat(64);
 x.source.digest=async()=>digest;
 const page=x.source.page;
 x.source.page=async(cursor,limit)=>{const result=await page(cursor,limit);if(cursor==='a')digest='b'.repeat(64);return result;};
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/source_digest_changed_during_scan/);
});
test('invalid trusted digest is rejected',async()=>{
 const x=fixture();x.source.digest=async()=>'not-a-digest';
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/invalid_digest/);
});

test('revision mutation inside first page prevents fetching second page',async()=>{
 const x=fixture(),page=x.source.page;let calls=0;
 x.source.page=async(...args)=>{calls++;const result=await page(...args);x.change('r2');return result;};
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/source_changed_between_pages/);
 assert.equal(calls,1);
});
test('revision mutation before second page prevents its fetch',async()=>{
 const x=fixture(),revision=x.source.revision,page=x.source.page;let checks=0,calls=0;
 x.source.revision=async()=>{checks++;return checks>=4?'r2':revision();};
 x.source.page=async(...args)=>{calls++;return page(...args);};
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/source_changed_between_pages/);
 assert.equal(calls,1);
});

test('total row cap blocks complete-looking but oversized snapshots',async()=>{
 const x=fixture();
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1,maxRows:1}),/row_limit_exceeded/);
});
test('invalid total row limits fail before reading any page',async()=>{
 const x=fixture(),page=x.source.page;let calls=0;
 x.source.page=async(...args)=>{calls++;return page(...args);};
 for(const maxRows of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1]){
  await assert.rejects(loadCompleteHybridPages(x.source,{maxRows}),/invalid_limits/);
 }
 assert.equal(calls,0);
});
test('row limit exactly equal to full snapshot size is allowed',async()=>{
 const x=fixture(),snapshot=await loadCompleteHybridPages(x.source,{pageSize:1,maxRows:2});
 assert.deepEqual(snapshot.rows.map(r=>r.id),['a','b']);
});

test('authoritative count must match all paginated rows',async()=>{
 const x=fixture();x.source.count=async()=>3;
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/source_count_mismatch/);
});
test('source count mutation during scan fails closed',async()=>{
 const x=fixture();let count=2;x.source.count=async()=>count;
 const page=x.source.page;
 x.source.page=async(...args)=>{const result=await page(...args);count=3;return result;};
 await assert.rejects(loadCompleteHybridPages(x.source,{pageSize:1}),/source_count_changed_during_scan/);
});
test('invalid or excessive authoritative count rejects before reading pages',async()=>{
 for(const count of [-1,1.5,3]){
  const x=fixture();let calls=0;const page=x.source.page;
  x.source.count=async()=>count;
  x.source.page=async(...args)=>{calls++;return page(...args);};
  await assert.rejects(loadCompleteHybridPages(x.source,{maxRows:2}),/invalid_source_count/);
  assert.equal(calls,0);
 }
});
test('matching authoritative count permits complete snapshot',async()=>{
 const x=fixture();x.source.count=async()=>2;
 const result=await loadCompleteHybridPages(x.source,{pageSize:1});
 assert.equal(result.rows.length,2);
});

test('strict count mode rejects missing source counter before reading pages',async()=>{
 const x=fixture(),page=x.source.page;let calls=0;
 x.source.page=async(...args)=>{calls++;return page(...args);};
 await assert.rejects(loadCompleteHybridPages(x.source,{requireCount:true}),/source_count_required/);
 assert.equal(calls,0);
});
test('strict count mode rejects undefined count without returning snapshot',async()=>{
 const x=fixture();x.source.count=async()=>undefined;
 await assert.rejects(loadCompleteHybridPages(x.source,{requireCount:true}),/source_count_required/);
});
test('strict count mode accepts matching stable authoritative count',async()=>{
 const x=fixture();x.source.count=async()=>2;
 const snapshot=await loadCompleteHybridPages(x.source,{pageSize:1,requireCount:true});
 assert.deepEqual(snapshot.rows.map(r=>r.id),['a','b']);
});

test('strict digest mode rejects missing source digest before reading pages',async()=>{
 const x=fixture(),page=x.source.page;let calls=0;
 x.source.page=async(...args)=>{calls++;return page(...args);};
 await assert.rejects(loadCompleteHybridPages(x.source,{requireDigest:true}),/source_digest_required/);
 assert.equal(calls,0);
});
test('strict digest mode rejects undefined digest',async()=>{
 const x=fixture();x.source.digest=async()=>undefined;
 await assert.rejects(loadCompleteHybridPages(x.source,{requireDigest:true}),/source_digest_required/);
});
test('strict count and digest mode accepts stable evidence',async()=>{
 const x=fixture();x.source.count=async()=>2;x.source.digest=async()=> 'a'.repeat(64);
 const snapshot=await loadCompleteHybridPages(x.source,{pageSize:1,requireCount:true,requireDigest:true});
 assert.equal(snapshot.rows.length,2);
 assert.equal(snapshot.digest,'a'.repeat(64));
});
