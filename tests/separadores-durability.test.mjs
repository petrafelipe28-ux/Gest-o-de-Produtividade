import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
const dir=new URL('./.separadores-durability-build/',import.meta.url);await mkdir(dir,{recursive:true});after(()=>rm(dir,{recursive:true,force:true}));
const result=await build({entryPoints:['server/db.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'isolated-services',setup(b){
 b.onLoad({filter:/server[\\/](firebase|redis)\.ts$/},async({path})=>{
  const source=await readFile(path,'utf8'),names=[...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]),constants=[...source.matchAll(/export\s+const\s+(\w+)/g)].map(m=>m[1]);
  return {loader:'js',contents:[...names.map(n=>`export const ${n}=(...args)=>globalThis.__sepServices.${n}?.(...args);`),...constants.map(n=>`export const ${n}=null;`)].join('\n')};
 });
}}]});await writeFile(new URL('db.mjs',dir),result.outputFiles[0].text);
globalThis.__sepServices={};const {db}=await import(new URL('db.mjs',dir).href);
function fixture(){const d=new db.constructor();d.persist=()=>{};d.data.separadores=[{id:'existing',nome:'Original',ativo:false}];d.data.lancamentos=[{id:'row',separador_id:'existing',separador_nome:'Original'}];return d;}
test('failed or delayed creation never publishes a phantom operator',async()=>{
 const d=fixture();let release;globalThis.__sepServices={saveDocumentToFirestore:()=>new Promise(r=>{release=r;}),saveSeparadoresToUpstash:async()=>{}};
 const work=d.addSeparador('New');await Promise.resolve();await Promise.resolve();assert.equal(d.getSeparadores().length,1);
 release(true);const saved=await work;assert.equal(d.getSeparadores().length,2);assert.equal(saved.nome,'New');
 globalThis.__sepServices.saveDocumentToFirestore=async()=>{throw Error('unavailable');};
 await assert.rejects(d.addSeparador('Other'),/unavailable/);assert.equal(d.getSeparadores().length,2);
});
test('failed reactivation and rename preserve the original state and historical display names',async()=>{
 const d=fixture(),before=structuredClone(d.data);globalThis.__sepServices={saveDocumentToFirestore:async()=>{throw Error('offline');}};
 await assert.rejects(d.addSeparador('Original'),/offline/);await assert.rejects(d.updateSeparador('existing',{nome:'Changed',ativo:true}),/offline/);
 assert.deepEqual(d.data,before);
 globalThis.__sepServices={saveDocumentToFirestore:async()=>true,saveSeparadoresToUpstash:async()=>{throw Error('cache-only');}};
 const changed=await d.updateSeparador('existing',{nome:'Changed',ativo:true});assert.equal(changed.nome,'Changed');assert.equal(d.data.lancamentos[0].separador_nome,'Changed');
});
test('failed or incomplete bulk persistence preserves RAM; complete persistence publishes the staged IDs',async()=>{
 const d=fixture(),before=structuredClone(d.data),rows=[{id:'existing',nome:'Updated',ativo:true},{id:'new',nome:'New',ativo:true}];
 globalThis.__sepServices={batchSaveToFirestore:async()=>{throw Error('offline');}};
 await assert.rejects(d.bulkUpsertSeparadores(rows),/offline/);assert.deepEqual(d.data,before);
 globalThis.__sepServices.batchSaveToFirestore=async()=>0;
 await assert.rejects(d.bulkUpsertSeparadores(rows),/não confirmada/);assert.deepEqual(d.data,before);
 globalThis.__sepServices.batchSaveToFirestore=async(_col,items)=>items.length;
 const saved=await d.bulkUpsertSeparadores(rows);assert.deepEqual(saved,{inserted:1,updated:1,total:2});assert.deepEqual(d.data.separadores.map(x=>x.id),['existing','new']);assert.equal(d.data.lancamentos[0].separador_nome,'Updated');
});
test('concurrent duplicate creation commits once and a failed operation does not poison the queue',async()=>{
 const d=fixture();let writes=0;
 globalThis.__sepServices={saveDocumentToFirestore:async()=>{writes++;await Promise.resolve();return true;},saveSeparadoresToUpstash:async()=>{}};
 const [a,b]=await Promise.all([d.addSeparador('Concurrent'),d.addSeparador('Concurrent')]);
 assert.equal(a.id,b.id);assert.equal(writes,1);assert.equal(d.data.separadores.length,2);
 globalThis.__sepServices.saveDocumentToFirestore=async()=>{throw Error('offline');};
 await assert.rejects(d.updateSeparador('existing',{nome:'Failed'}),/offline/);
 globalThis.__sepServices.saveDocumentToFirestore=async()=>true;
 await d.updateSeparador('existing',{nome:'Recovered'});assert.equal(d.data.separadores[0].nome,'Recovered');
});
test('failed deletion preserves the operator and all tombstones; confirmed deletion publishes once',async()=>{
 const d=fixture(),before=structuredClone(d.data);globalThis.__sepServices={batchDeleteFromFirestore:async()=>{throw Error('offline');}};
 await assert.rejects(d.deleteSeparador('existing'),/offline/);assert.deepEqual(d.data,before);
 let deleted;globalThis.__sepServices={batchDeleteFromFirestore:async(_collection,ids)=>{deleted=ids;},saveSeparadoresToUpstash:async()=>{}};
 assert.equal(await d.deleteSeparador('existing'),true);assert.deepEqual(deleted,['existing']);assert.equal(d.data.separadores.length,0);assert(d.data.deleted_separadores.includes('existing'));
 assert.equal(await d.deleteSeparador('existing'),false);
});
