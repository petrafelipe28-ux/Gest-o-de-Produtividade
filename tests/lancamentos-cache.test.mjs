import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { transformSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const result = await build({ entryPoints:['server/lancamentosCache.ts'],bundle:true,platform:'node',format:'esm',write:false });
const {loadLancamentosPartitions:load,saveLancamentosPartitions:save,LANCAMENTOS_MANIFEST:manifest}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
function fake(initial={}) {
  const data=new Map(Object.entries(initial)), deadlines=new Map(), calls=[];
  const client={persist:async k=>deadlines.delete(k)?1:0,get:async k=>data.get(k)??null,exists:async k=>data.has(k)?1:0,set:async(k,v,...args)=>{
    calls.push([k,...args]); if(args.includes('NX')&&data.has(k))return null;
    data.set(k,v); if(args.includes('EX'))deadlines.set(k,args[args.indexOf('EX')+1]); return 'OK';
  },eval:async(script,n,key,legacy,expected,next,seconds)=>{
    if(n===1){if(data.has(key)&&(!deadlines.has(key)||deadlines.get(key)>legacy))deadlines.set(key,legacy);return 1;}
    if((data.get(key)??'')!==expected)return 0;
    const retained=new Set(JSON.parse(next).parts.map(p=>p.key));
    for(const p of JSON.parse(data.get(key)||'{"parts":[]}').parts)if(!retained.has(p.key))deadlines.set(p.key,60);
    data.set(key,next); deadlines.delete(legacy);return 1;
  }};
  return {client,data,deadlines,calls};
}
const rows=[{id:'a',data:'2026-09-30T23:00:00Z'},{id:'b',data:'2026-10-30T10:00:00Z'}];
test('migration publishes monthly parts before manifest, retains legacy durably',async()=>{
  const f=fake({'upstash:lancamentos':JSON.stringify(rows)});
  assert.deepEqual(await load(f.client,()=>{throw Error('unexpected Firebase read')}),rows);
  await save(f.client,rows); const parts=JSON.parse(f.data.get(manifest)).parts;
  assert.equal(parts.length,2); for(const p of parts){assert.ok(f.data.has(p.key));assert.equal(f.deadlines.has(p.key),false);}
  assert.equal(f.deadlines.has('upstash:lancamentos'),false);assert.equal(f.deadlines.has(manifest),false);
});
test('unchanged partitions become durable; replaced generations live only 60 seconds',async()=>{
  const f=fake();await load(f.client,()=>[]);await save(f.client,rows);
  const old=JSON.parse(f.data.get(manifest)).parts;
  f.deadlines.set(old[0].key,100);await save(f.client,[rows[0],{...rows[1],itens:12}]);
  assert.equal(f.deadlines.has(old[0].key),false);assert.equal(f.deadlines.get(old[1].key),60);
});
test('only missing month is recovered, never whole history or boxes',async()=>{
  const f=fake();await load(f.client,()=>[]);await save(f.client,rows);
  const p=JSON.parse(f.data.get(manifest)).parts[0];f.data.delete(p.key);const calls=[];
  assert.deepEqual(await load(f.client,async month=>{calls.push(month);return [rows[0]]}),rows);
  assert.deepEqual(calls,['2026-09']);await save(f.client,rows);assert.equal(f.deadlines.has(p.key),false);
});
test('quota failure does not overwrite manifest or return partial history',async()=>{
  const f=fake();await load(f.client,()=>[]);await save(f.client,rows);const original=f.data.get(manifest);
  f.data.delete(JSON.parse(original).parts[1].key);
  await assert.rejects(load(f.client,async()=>{throw Error('RESOURCE_EXHAUSTED')}),/RESOURCE_EXHAUSTED/);
  assert.equal(f.data.get(manifest),original);
});
test('stale publisher is rejected and cannot replace another instance',async()=>{
  const f=fake();await load(f.client,()=>[]);f.data.set(manifest,'{"version":1,"parts":[]}');
  await assert.rejects(save(f.client,rows),/outra instância/);assert.equal(f.calls.length,0);
});
test('legacy records without dates remain durable; duplicate IDs are rejected',async()=>{
  const f=fake();await load(f.client,()=>[]);await save(f.client,[{id:'old'}]);
  const p=JSON.parse(f.data.get(manifest)).parts[0];assert.equal(p.month,'sem-data');assert.equal(f.deadlines.has(p.key),false);
  await assert.rejects(save(f.client,[rows[0],rows[0]]),/duplicados/);
});

const firebaseSource=readFileSync('server/firebase.ts','utf8');
const recoveryStart=firebaseSource.indexOf('export async function recuperarLancamentosFirestore');
const recoveryEnd=firebaseSource.indexOf('export async function carregarTodosLancamentosFirestore',recoveryStart);
const recoveryCode=transformSync(firebaseSource.slice(recoveryStart,recoveryEnd).replace('export async','async'),{loader:'ts'}).code;
function recoveryFixture(fail=false, code=recoveryCode, collectionName='lancamentos') {
  const queries=[];let page=0;
  const ctx={firebasePrimaryTarget:()=>false,getFirestoreDb:()=>({}),collection:(db,name)=>{assert.equal(name,collectionName);return name},
    documentId:()=>'__name__',orderBy:(...args)=>['order',...args],where:(...args)=>['where',...args],
    startAfter:doc=>['after',doc.id],limit:n=>['limit',n],query:(...args)=>args,
    getDocsFromServer:async q=>{queries.push(q);page++;if(fail&&page===2)throw Error('quota');
      const count=page===1?500:3;return {size:count,docs:Array.from({length:count},(_,i)=>({id:`${page}-${i}`,data:()=>({data:'2026-12-01'})}))};}};
  const run=vm.runInNewContext(code+'\nrecuperarLancamentosFirestore;',ctx);return {run,queries};
}
test('Firebase recovery paginates beyond 500 and respects December month boundaries',async()=>{
  const f=recoveryFixture();const rows=await f.run('2026-12');assert.equal(rows.length,503);assert.equal(f.queries.length,2);
  assert.ok(JSON.stringify(f.queries[0]).includes('2027-01'));assert.ok(JSON.stringify(f.queries[1]).includes('1-499'));
});
test('Firebase pagination failure never returns the successful first page as complete',async()=>{
  await assert.rejects(recoveryFixture(true).run('2026-12'),/quota/);
});

test('loading existing monthly keys removes old TTL',async()=>{
 const f=fake();await load(f.client,()=>[]);await save(f.client,rows);
 const parts=JSON.parse(f.data.get(manifest)).parts;
 f.deadlines.set(parts[0].key,604800);f.deadlines.set(parts[1].key,45);
 await load(f.client,()=>{throw Error('unexpected recovery')});
 assert.equal(f.deadlines.has(parts[0].key),false);assert.equal(f.deadlines.has(parts[1].key),false);
});

const resetStart=firebaseSource.indexOf('export async function recuperarReiniciosFirestore');
const resetEnd=firebaseSource.indexOf('export async function carregarTodosReiniciosProdutividadeFirestore',resetStart);
const resetCode=transformSync(firebaseSource.slice(resetStart,resetEnd).replace('export async','async').replace('recuperarReiniciosFirestore','recuperarLancamentosFirestore'),{loader:'ts'}).code;
test('reset recovery paginates all records beyond the old 500 limit',async()=>{
 const f=recoveryFixture(false,resetCode,'reinicios_produtividade');assert.equal((await f.run()).length,503);assert.equal(f.queries.length,2);
});
test('reset pagination failure rejects instead of losing reset markers',async()=>{
 await assert.rejects(recoveryFixture(true,resetCode,'reinicios_produtividade').run(),/quota/);
});
test('pending mutation ignores all cache records without trying monthly recovery',async()=>{
 const f=fake();await load(f.client,()=>[]);await save(f.client,rows);
 let called=false;
 assert.equal(await load(f.client,async()=>{called=true;return rows},true),undefined);
 assert.equal(called,false);
});

test('unchanged month is not sent again and missing part is repaired',async()=>{
 const f=fake();await load(f.client,()=>[]);await save(f.client,rows);const p=JSON.parse(f.data.get(manifest)).parts;f.calls.length=0;
 await save(f.client,rows);assert.equal(f.calls.length,0);
 f.data.delete(p[0].key);await save(f.client,rows);assert.deepEqual(f.calls.map(x=>x[0]),[p[0].key]);
});

test('append-only publication skips unchanged old serialization and repairs missing partition',async()=>{
 const f=fake();await load(f.client,()=>[]);let reads=0;
 const first={id:'old',data:'2026-09-01',get itens(){reads++;return 2}};
 const history=[first,{id:'new',data:'2026-12-01'}];await save(f.client,history);const initial=reads;
 history.push({id:'append',data:'2026-12-02'});await save(f.client,history,true);assert.equal(reads,initial);
 const old=JSON.parse(f.data.get(manifest)).parts.find(p=>p.month==='2026-09');f.data.delete(old.key);
 await save(f.client,history,true);assert.ok(reads>initial);assert.ok(f.data.has(old.key));
 const edited=history.map(row=>row.id==='old'?{...row,itens:9}:row);await save(f.client,edited,true);
 const next=JSON.parse(f.data.get(manifest)).parts.find(p=>p.month==='2026-09');assert.equal(JSON.parse(f.data.get(next.key))[0].itens,9);
});

test('missing part can be restored from exact legacy snapshot without Firebase',async()=>{const f=fake({'upstash:lancamentos':JSON.stringify(rows)});await load(f.client,()=>[]);await save(f.client,rows);const p=JSON.parse(f.data.get(manifest)).parts[0];f.data.delete(p.key);assert.deepEqual(await load(f.client,()=>{throw Error('unexpected remote read')}),rows);assert.ok(f.data.has(p.key));});

test('journal only restores an exact manifest hash; divergent data stays blocked',async()=>{const f=fake();await load(f.client,()=>[]);await save(f.client,rows);const p=JSON.parse(f.data.get(manifest)).parts[0];f.data.delete(p.key);await assert.rejects(load(f.client,async()=>{throw Error('quota')},false,async()=>[{...rows[0],itens:99}]),/quota/);assert.equal(f.data.has(p.key),false);assert.deepEqual(await load(f.client,async()=>{throw Error('unexpected Firebase')},false,async()=>[rows[0]]),rows);assert.ok(f.data.has(p.key));});

test('Redis primary mode loads surviving months and never republishes incomplete manifest',async()=>{
 const f=fake();await load(f.client,()=>[]);await save(f.client,rows);const original=f.data.get(manifest);const parts=JSON.parse(original).parts;
 f.data.delete(parts[0].key);const missing=[];
 assert.deepEqual(await load(f.client,()=>{throw Error('unexpected Firebase')},false,undefined,missing),[rows[1]]);
 assert.deepEqual(missing,[{month:'2026-09',expected:1}]);
 await assert.rejects(save(f.client,[rows[1],{id:'c',data:'2026-12-11'}]),/Manifesto incompleto/);
 assert.equal(f.data.get(manifest),original);assert.ok(f.data.has(parts[1].key));
});

