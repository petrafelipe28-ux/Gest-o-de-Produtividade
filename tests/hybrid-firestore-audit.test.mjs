import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridFirestoreAudit.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {auditFirestoreCollection}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
function fixture(){
 let authenticated=true,revision='v1';
 const rows=[{id:'a'},{id:'b'},{id:'c'}];
 return {rows,auth:v=>authenticated=v,rev:v=>revision=v,port:{
  authenticated:()=>authenticated,revision:async()=>revision,count:async()=>rows.length,
  page:async(after,limit)=>rows.filter(r=>after===null||r.id>after).slice(0,limit)
 }};
}
test('reads all ordered pages and checks monotonic marker',async()=>{
 const x=fixture(),r=await auditFirestoreCollection(x.port,{pageSize:2});
 assert.deepEqual(r.rows.map(row=>row.id),['a','b','c']);
 assert.equal(r.revision,'v1');
});
test('rejects absent or expired authenticated identity',async()=>{
 const x=fixture();x.auth(false);
 await assert.rejects(auditFirestoreCollection(x.port),/identity_not_authenticated/);
 const y=fixture(),page=y.port.page;
 y.port.page=async(...args)=>{const result=await page(...args);y.auth(false);return result;};
 await assert.rejects(auditFirestoreCollection(y.port,{pageSize:1}),/identity_expired/);
});
test('rejects an identity lost while the final revision is being read',async()=>{
 const x=fixture();let counts=0;
 x.port.count=async()=>{counts++;return x.rows.length;};
 x.port.revision=async()=>{if(counts===2)x.auth(false);return 'v1';};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/identity_expired/);
});
test('accepts Firestore UTF-8 document ordering across Unicode planes',async()=>{
 const x=fixture();x.rows.splice(0,x.rows.length,{id:'\uE000'},{id:'\u{10000}'});
 x.port.page=async(after,limit)=>x.rows.filter(r=>after===null||Buffer.compare(Buffer.from(r.id),Buffer.from(after))>0).slice(0,limit);
 const result=await auditFirestoreCollection(x.port,{pageSize:1});
 assert.deepEqual(result.rows,x.rows);
});
test('rejects UTF-8 document order reversed across Unicode planes',async()=>{
 const x=fixture();x.rows.splice(0,x.rows.length,{id:'\u{10000}'},{id:'\uE000'});
 x.port.page=async()=>x.rows;
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/non_monotonic_document_ids/);
});
test('requires a real monotonic marker',async()=>{
 const x=fixture();x.rev(null);
 await assert.rejects(auditFirestoreCollection(x.port),/missing_monotonic_revision/);
});
test('rejects mutation and nonmonotonic IDs',async()=>{
 const x=fixture(),page=x.port.page;
 x.port.page=async(...args)=>{const result=await page(...args);x.rev('v2');return result;};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:1}),/revision_changed_between_pages/);
 const y=fixture();y.port.page=async()=>[{id:'b'},{id:'a'}];
 await assert.rejects(auditFirestoreCollection(y.port,{pageSize:2}),/non_monotonic_document_ids/);
});

test('aggregate count mismatch blocks a partial Firestore snapshot',async()=>{
 const x=fixture();x.port.count=async()=>4;
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/count_changed_or_incomplete/);
});
test('count drift during pagination blocks recovery',async()=>{
 const x=fixture();let count=3;
 x.port.count=async()=>count;
 const page=x.port.page;
 x.port.page=async(...args)=>{const result=await page(...args);count=4;return result;};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/count_changed_or_incomplete/);
});

test('revision change during initial aggregate count blocks audit',async()=>{
 const x=fixture(),count=x.port.count;
 x.port.count=async()=>{const n=await count();x.rev('v2');return n;};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/revision_changed_during_count|revision_changed_between_pages/);
});
test('revision change during final aggregate count blocks audit',async()=>{
 const x=fixture(),count=x.port.count;let calls=0;
 x.port.count=async()=>{const n=await count();if(++calls===2)x.rev('v2');return n;};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/revision_changed_during_count/);
});

test('refuses excessive aggregate document count before pagination',async()=>{
 const x=fixture();let pageCalled=false;
 x.port.page=async()=>{pageCalled=true;return [];};
 await assert.rejects(auditFirestoreCollection(x.port,{maxDocuments:2}),/document_limit_exceeded/);
 assert.equal(pageCalled,false);
});
test('rejects excess rows if count becomes stale during paging',async()=>{
 const x=fixture(),page=x.port.page;
 x.port.count=async()=>2;
 x.port.page=page;
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:2}),/document_limit_exceeded/);
});
test('rejects invalid document limits',async()=>{
 const x=fixture();
 await assert.rejects(auditFirestoreCollection(x.port,{maxDocuments:0}),/invalid_document_limit/);
});

test('detects revision change inside a page before reading more pages',async()=>{
 const x=fixture(),page=x.port.page;let calls=0;
 x.port.page=async(...args)=>{calls++;const result=await page(...args);x.rev('v2');return result;};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:1}),/revision_changed_between_pages/);
 assert.equal(calls,1);
});
test('rejects mutation after one page before fetching the next',async()=>{
 const x=fixture(),page=x.port.page;let revisions=0,calls=0;
 x.port.revision=async()=>{revisions++;if(revisions===5)x.rev('v2');return await Promise.resolve(revisions===5?'v2':revisions>5?'v2':'v1');};
 x.port.page=async(...args)=>{calls++;return page(...args);};
 await assert.rejects(auditFirestoreCollection(x.port,{pageSize:1}),/revision_changed_between_pages/);
 assert.equal(calls,1);
});
