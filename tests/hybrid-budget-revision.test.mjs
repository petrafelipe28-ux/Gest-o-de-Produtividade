import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// Exercise the actual budget wrappers and transaction helper. Only the cloud,
// budget ledger, authority and coverage proof are simulated; no services used.
const built=await build({entryPoints:['server/firestoreBudget.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/^firebase\/firestore$/},()=>({path:'sdk',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/resourceBudgetManager$/},()=>({path:'budget',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/migrationAuthority$/},()=>({path:'authority',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/hybridRevisionCoverage$/},()=>({path:'coverage',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='sdk'?['doc','getDoc','getDocFromServer','getDocs','getDocsFromServer','getCountFromServer','setDoc','deleteDoc','writeBatch','runTransaction'].map(n=>`export const ${n}=(...args)=>globalThis.__budgetFixture.${n}(...args);`).join('\n'):path==='budget'?"export const resourceBudget={firestore:async(kind,n,fn)=>{globalThis.__budgetFixture.charges.push([kind,n]);return fn();}};":path==='authority'?"export const firebasePrimaryTarget=()=>globalThis.__budgetFixture.primary;export const currentMigrationCertificate=()=>{};":"export const assertHybridRevisionCoverage=()=>{if(!globalThis.__budgetFixture.coverage)throw Error('HYBRID_REVISION_COVERAGE_BLOCKED');};"}));
}}]});
const api=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const previous=process.env.CD_HYBRID_REVISION_WRITER_ENABLED;
after(()=>{if(previous===undefined)delete process.env.CD_HYBRID_REVISION_WRITER_ENABLED;else process.env.CD_HYBRID_REVISION_WRITER_ENABLED=previous;delete globalThis.__budgetFixture;});
const marker={version:1,revision:1,coversAllMutations:true,writerProtocol:'hybrid-transactional-v1'};
function setup(){
 const db={},docs=new Map([['config/hybrid_firestore_revision_v1',structuredClone(marker)]]);let version=0;
 const read=ref=>({exists:()=>docs.has(ref.path),data:()=>structuredClone(docs.get(ref.path))});
 const apply=pending=>{for(const [name,ref,data,options] of pending){if(name==='delete')docs.delete(ref.path);else docs.set(ref.path,options?.merge?{...docs.get(ref.path),...data}:structuredClone(data));}if(pending.length)version++;};
 const fixture={db,docs,charges:[],primary:true,coverage:true,doc:(_db,...parts)=>({path:parts.join('/'),firestore:db}),
  runTransaction:async(_db,callback)=>{for(let i=0;i<8;i++){const before=version,pending=[];let wrote=false;
   const tx={get:async ref=>{if(wrote)throw Error('read_after_write');return read(ref);}};
   for(const name of ['set','update','delete'])tx[name]=(...args)=>{wrote=true;pending.push([name,...args]);return tx;};
   const value=await callback(tx);if(version!==before)continue;apply(pending);return value;
  }throw Error('retry_exhausted');},
  setDoc:async(...args)=>apply([['set',...args]]),deleteDoc:async(...args)=>apply([['delete',...args]]),
  writeBatch:()=>{const pending=[],batch={commit:async()=>apply(pending)};for(const name of ['set','update','delete'])batch[name]=(...args)=>{pending.push([name,...args]);return batch;};return batch;}
 };
 globalThis.__budgetFixture=fixture;return fixture;
}
test('actual set, delete and mixed batch commit each revision with data and budget',async()=>{
 const f=setup();process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';await api.claimFirestoreWriter(f.db);
 const ref=api.doc(f.db,'tempos_ociosos','a');await api.setDoc(ref,{id:'a'});assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,2);
 const batch=api.writeBatch(f.db);batch.update(ref,{value:2});batch.set(api.doc(f.db,'reinicios_produtividade','r'),{id:'r'});await batch.commit();
 assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,3);assert.equal(f.docs.get(ref.path).value,2);
 await api.deleteDoc(ref);assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,4);assert.equal(f.docs.has(ref.path),false);
 assert.ok(f.charges.some(([kind,count])=>kind==='writes'&&count===3));assert.ok(f.charges.some(([kind,count])=>kind==='deletes'&&count===1));
 await assert.rejects(batch.commit(),/já enviado/);
});
test('coverage, invalid marker and fenced writer cannot commit data',async()=>{
 const f=setup();process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';await api.claimFirestoreWriter(f.db);const ref=api.doc(f.db,'lancamentos','a');
 f.coverage=false;await assert.rejects(api.setDoc(ref,{id:'a'}),/COVERAGE_BLOCKED/);assert.equal(f.docs.has(ref.path),false);
 f.coverage=true;f.docs.set('config/hybrid_firestore_revision_v1',{...marker,coversAllMutations:false});await assert.rejects(api.setDoc(ref,{id:'a'}),/invalid_marker/);assert.equal(f.docs.has(ref.path),false);
 f.docs.delete('config/runtime_writer_v1');await assert.rejects(api.deleteDoc(ref),/substituída/);
});
test('unrelated outbox writes and default mode do not update the marker',async()=>{
 const f=setup();await api.claimFirestoreWriter(f.db);process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';f.coverage=false;
 const outbox=api.doc(f.db,'sharepoint_outbox','a');await api.setDoc(outbox,{id:'a'});assert.deepEqual(f.docs.get(outbox.path),{id:'a'});
 delete process.env.CD_HYBRID_REVISION_WRITER_ENABLED;await api.setDoc(api.doc(f.db,'tempos_ociosos','a'),{id:'a'});
 assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,1);
});
test('tracked 500-operation batch fails without data or revision changes',async()=>{
 const f=setup();process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';await api.claimFirestoreWriter(f.db);const batch=api.writeBatch(f.db);
 for(let i=0;i<500;i++)batch.set(api.doc(f.db,'tempos_ociosos',String(i)),{i});
 await assert.rejects(batch.commit(),/muito grande/);assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,1);assert.equal(f.docs.has('tempos_ociosos/0'),false);
});
test('concurrent wrapper transactions retry and keep both increments',async()=>{
 const f=setup();process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';await api.claimFirestoreWriter(f.db);
 await Promise.all(['a','b'].map(id=>api.setDoc(api.doc(f.db,'tempos_ociosos',id),{id})));
 assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,3);
 assert.deepEqual(f.docs.get('tempos_ociosos/a'),{id:'a'});assert.deepEqual(f.docs.get('tempos_ociosos/b'),{id:'b'});
});
test('unfenced non-primary writer fails closed for tracked collections',async()=>{
 const f=setup();f.primary=false;process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';
 await assert.rejects(api.setDoc(api.doc(f.db,'tempos_ociosos','a'),{id:'a'}),/UNFENCED/);assert.equal(f.docs.has('tempos_ociosos/a'),false);
});
test('unrelated non-primary batch retains native batch path and charges',async()=>{
 const f=setup();f.primary=false;f.coverage=false;process.env.CD_HYBRID_REVISION_WRITER_ENABLED='true';
 const ref=api.doc(f.db,'sharepoint_outbox','b'),batch=api.writeBatch(f.db);batch.set(ref,{id:'b'});await batch.commit();
 assert.deepEqual(f.docs.get(ref.path),{id:'b'});assert.equal(f.docs.get('config/hybrid_firestore_revision_v1').revision,1);assert.deepEqual(f.charges,[['writes',1]]);
});
