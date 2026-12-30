import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdir,writeFile,rm} from 'node:fs/promises';
const folder=new URL('./.firebase-primary-test/',import.meta.url);await mkdir(folder,{recursive:true});after(()=>rm(folder,{recursive:true,force:true}));
const env={...process.env};process.env.FIRESTORE_BACKEND_TARGET='cd-produtividade';process.env.REDIS_PRIMARY_TEMPORARY='false';after(()=>{process.env=env;});
const clone=x=>x===undefined?x:structuredClone(x);
function setup(){
 const docs=new Map(),versions=new Map();let lost=false,offline=false;
 const db={};
 const snap=ref=>({exists:()=>docs.has(ref.path),data:()=>clone(docs.get(ref.path))});
 globalThis.__primaryCloud={db,doc:(_db,col,id)=>({path:col+'/'+id,firestore:db}),getDocFromServer:async ref=>{if(offline)throw Error('offline');return snap(ref);},getDoc:async ref=>snap(ref),writeBatch:()=>({}),runTransaction:async(_db,update)=>{
  for(let attempt=0;attempt<5;attempt++){
   const reads=new Map(),pending=[];let writing=false;
   const tx={get:async ref=>{if(writing)throw Error('read_after_write');reads.set(ref.path,versions.get(ref.path)||0);return snap(ref);},set:(ref,value,options)=>{writing=true;pending.push([ref.path,clone(value),options]);},delete:ref=>{writing=true;pending.push([ref.path,undefined]);}};
   const result=await update(tx);if(offline)throw Error('offline');
   if([...reads].some(([k,v])=>(versions.get(k)||0)!==v))continue;
   for(const [key,value,options] of pending){if(value===undefined)docs.delete(key);else docs.set(key,options?.merge?{...docs.get(key),...value}:value);versions.set(key,(versions.get(key)||0)+1);}
   if(lost&&pending.length){lost=false;throw Error('lost_response');}return result;
  }throw Error('conflict');
 }};
 return {docs,db,set:(key,value)=>{docs.set(key,clone(value));versions.set(key,(versions.get(key)||0)+1);},lose:()=>{lost=true;},offline:value=>{offline=value;}};
}
async function load(name){
 const contents=`export * from './server/migrationAuthority';export * from './server/launchSnapshotRecovery';export * from './server/firestoreLaunchJournal';export * from './server/firestoreBudget';export * from './server/firestorePickingJournal';export * from './server/lancamentoConfirmation';`;
 const result=await build({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'fake',setup(b){
 b.onLoad({filter:/server[\\/]firebase\.ts$/},()=>({loader:'js',contents:'export const getFirestoreDb=()=>globalThis.__primaryCloud.db;'}));
 b.onLoad({filter:/server[\\/]resourceBudgetManager\.ts$/},()=>({loader:'js',contents:'export const resourceBudget={firestore:async(_kind,_units,fn)=>fn()};'}));
 b.onResolve({filter:/^firebase\/firestore$/},()=>({path:'sdk',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:['doc','getDoc','getDocFromServer','getDocs','getDocsFromServer','getCountFromServer','setDoc','deleteDoc','writeBatch','runTransaction'].map(n=>`export const ${n}=(...args)=>globalThis.__primaryCloud.${n}(...args);`).join('\n')}));
 }}]});await writeFile(new URL(name+'.mjs',folder),result.outputFiles[0].text);return import(new URL(name+'.mjs',folder).href);
}
const api=await load('a'),second=await load('b');
const h='a'.repeat(64),certificate={version:1,status:'active',id:h,project:'cd-produtividade',database:'(default)',source:{baseRevision:'1:base',baseCount:1,overlayRevision:'overlay',overlayCount:0,overlayReceipts:0,journalRevision:'10',frozenAt:'2026-12-14T12:00:00Z'},compactDigest:h,caixasRevision:'1:'+h,launchSnapshot:h,launchCount:0,boxCount:1,canonicalVerified:true,pendingDigest:h,planId:h,budget:{day:'2026-12-14',reads:0,writes:0,basis:'reserved_upper_bound'}};
function seed(f){api.acceptMigrationCertificate(certificate);f.set('config/lancamentos_recovery_revision',{sequence:0,revision:'0:initial',snapshot:h});}
const row=(id='r1',caixa='1672211751')=>({id,caixa,pedido:'546759123',itens:10,data:'2026-12-14T12:00:00Z',separador_id:'sep',autor:'Original',autor_email:'original@example.invalid'});
test('authority rejects incomplete or mismatching project proof',()=>{assert.throws(()=>api.validateMigrationCertificate({...certificate,project:'other'}));assert.throws(()=>api.validateMigrationCertificate({...certificate,source:{...certificate.source,baseCount:undefined}}));assert.deepEqual(api.validateMigrationCertificate(certificate),certificate);});
test('zero boxes require explicit empty scope and nonempty data cannot masquerade as empty',()=>{
 assert.throws(()=>api.validateMigrationCertificate({...certificate,boxCount:0}));
 assert.equal(api.validateMigrationCertificate({...certificate,boxCount:0,boxesScope:'empty-authorized'}).boxCount,0);
 assert.throws(()=>api.validateMigrationCertificate({...certificate,boxesScope:'empty-authorized'}));
});
test('restart restores only an explicitly frozen and matching handoff without Redis',async()=>{
 const env={FIRESTORE_BACKEND_TARGET:'cd-produtividade',REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_HANDOFF_FROZEN:'yes',FIRESTORE_HANDOFF_PLAN_ID:h};let reads=0,inherited=0;
 const read=async()=>{reads++;return certificate;};
 for(const patch of [{FIRESTORE_HANDOFF_FROZEN:''},{FIRESTORE_HANDOFF_PLAN_ID:'b'.repeat(64)},{FIRESTORE_BACKEND_TARGET:'legacy'}])await assert.rejects(api.restoreMigrationAuthority(read,{...env,...patch},()=>inherited++));
 assert.equal(inherited,0);assert.equal(reads,1);
 assert.deepEqual(await api.restoreMigrationAuthority(read,env,()=>inherited++),certificate);assert.equal(inherited,1);
 await assert.rejects(api.restoreMigrationAuthority(async()=>({...certificate,project:'other'}),env,()=>inherited++));assert.equal(inherited,1);
});
test('complete snapshot readback detects missing, altered, duplicate and partial history',async()=>{
 const rows=[row(),row('r2','1672211752')];const p=api.buildPartitionedSnapshot(rows,'launches',0,'0:initial');assert.deepEqual(await api.recoverLaunchSnapshot(p.manifest,async i=>p.parts[i]),rows);
 await assert.rejects(api.recoverLaunchSnapshot(p.manifest,async()=>({...p.parts[0],payload:'[]'})));await assert.rejects(api.recoverLaunchSnapshot({...p.manifest,count:1},async i=>p.parts[i]));
 const duplicates=api.buildPartitionedSnapshot([row(),row()],'launches',0,'0:initial');await assert.rejects(api.recoverLaunchSnapshot(duplicates.manifest,async i=>duplicates.parts[i]));
 assert.throws(()=>api.applyLaunchChanges(rows,[],0,1,'1:x'));assert.throws(()=>api.applyLaunchChanges(rows,[{sequence:1,revision:'1:x',items:[{id:'invalid'}],deletedIds:[]}],0,1,'1:x'));
 const changed=api.applyLaunchChanges(rows,[{sequence:1,revision:'1:x',items:[],deletedIds:['r1']}],0,1,'1:x');assert.deepEqual(changed,[rows[1]]);
});
test('new boxes keep absent capture date absent in snapshot',async()=>{const box={id:'cx_1',caixa:'1',pedido:'2',itens:10};const p=api.buildPartitionedSnapshot([box],'boxes',1,'1:'+h);assert.deepEqual(await api.recoverBoxesSnapshot(p.manifest,async i=>p.parts[i]),[box]);assert.equal('data_captacao' in p.parts[0],false);});
test('confirmation writes receipt, aliases, journal and canonical launch atomically',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);const identity=api.confirmationIdentity('test',{},'isolated_receipt_123');const r=row();const result=await api.commitLancamentoConfirmation(identity,[r],{lancamentos:[r]},async()=>[]);assert.equal(result.replayed,false);assert.deepEqual(f.docs.get('lancamentos/r1'),r);assert.equal(f.docs.get('config/lancamentos_recovery_revision').sequence,1);for(const key of api.launchAliasKeys(r))assert.equal(f.docs.get('config/lancamentos_aliases_'+key.slice(0,2)).owners[key],r.id);assert.equal([...f.docs.keys()].filter(k=>k.startsWith('lancamentos_changes/')).length,1);});
test('lost acknowledgement and restarted client replay exact receipt without duplication',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);const identity=api.confirmationIdentity('test',{},'isolated_receipt_124'),r=row();f.lose();await assert.rejects(api.commitLancamentoConfirmation(identity,[r],{lancamentos:[r]},async()=>[]),/lost_response/);second.acceptMigrationCertificate(certificate);await second.claimFirestoreWriter(f.db);const retry=await second.commitLancamentoConfirmation(identity,[r],{lancamentos:[r]},async()=>[]);assert.equal(retry.replayed,true);assert.equal(f.docs.get('config/lancamentos_recovery_revision').sequence,1);});
test('duplicate normalized box or order under another ID fails before all writes',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);const save=(r,id)=>api.commitLancamentoConfirmation(api.confirmationIdentity('test',{},id),[r],{lancamentos:[r]},async()=>[]);await save(row(),'isolated_receipt_125');const before=JSON.stringify([...f.docs]);await assert.rejects(save({...row('other'),caixa:'CX-01672211751'},'isolated_receipt_126'),/já confirmado/);assert.equal(JSON.stringify([...f.docs]),before);});
test('dependency outage publishes no receipt or late writes and same ID can retry',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);const identity=api.confirmationIdentity('test',{},'isolated_receipt_127');f.offline(true);await assert.rejects(api.commitLancamentoConfirmation(identity,[row()],{},async()=>[]),/offline/);assert.equal(f.docs.has('lancamentos/r1'),false);f.offline(false);await api.commitLancamentoConfirmation(identity,[row()],{},async()=>[]);assert.equal(f.docs.has('lancamentos/r1'),true);});
test('writer takeover fences previous instance for transaction, batch and direct writes',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);second.acceptMigrationCertificate(certificate);await second.claimFirestoreWriter(f.db);const ref=api.doc(f.db,'config','isolated');await assert.rejects(api.setDoc(ref,{x:1}),/substituída/);const batch=api.writeBatch(f.db);batch.set(ref,{x:2});await assert.rejects(batch.commit(),/substituída/);assert.equal(f.docs.has('config/isolated'),false);assert.equal(api.hasFirestoreWriterLease(),false);await second.setDoc(ref,{x:3});assert.deepEqual(f.docs.get('config/isolated'),{x:3});});
test('a transaction read before takeover retries and cannot commit after takeover',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);let release,entered;const ready=new Promise(r=>entered=r),wait=new Promise(r=>release=r);const first=api.runTransaction(f.db,async tx=>{entered();await wait;tx.set(api.doc(f.db,'config','late'),{x:1});});await ready;second.acceptMigrationCertificate(certificate);await second.claimFirestoreWriter(f.db);release();await assert.rejects(first,/substituída/);assert.equal(f.docs.has('config/late'),false);});
test('picking pending completion preserves author/date and replays without another journal',async()=>{const f=setup();seed(f);await api.claimFirestoreWriter(f.db);const original={...row(),pedido:'',itens:0,pedidoPendente:true};f.set('lancamentos/r1',original);for(const key of api.launchAliasKeys(original))f.set('config/lancamentos_aliases_'+key.slice(0,2),{version:1,owners:{[key]:original.id}});const next={...original,pedido:'546759123',itens:10,pedidoPendente:false},identity=api.confirmationIdentity('picking',{},'isolated_receipt_128');await api.commitFirestorePicking(identity,[],[{original,next}],{atualizados:[next]});assert.deepEqual(f.docs.get('lancamentos/r1'),next);await api.commitFirestorePicking(identity,[],[{original,next}],{atualizados:[next]});assert.equal(f.docs.get('config/lancamentos_recovery_revision').sequence,1);await assert.rejects(api.commitFirestorePicking(api.confirmationIdentity('bad',{},'isolated_receipt_129'),[],[{original:next,next:{...next,autor:'Other'}}],{}),/Original/);});
