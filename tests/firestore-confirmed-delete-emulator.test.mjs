import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import {build} from 'esbuild';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch} from 'firebase/firestore';

const dir=new URL('./.confirmed-delete-emulator/',import.meta.url);
await mkdir(dir,{recursive:true});after(()=>rm(dir,{recursive:true,force:true}));
const built=await build({entryPoints:['server/firebase.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'emulator-boundary',setup(b){
 b.onLoad({filter:/server[\\/]firebase\.ts$/},async({path})=>{
  const source=await readFile(path,'utf8'),needle='export function getFirestoreDb() {';
  if(!source.includes(needle))throw Error('test_database_injection_missing');
  return {loader:'ts',contents:source.replace(needle,needle+' return globalThis.__confirmedDeleteDb;')};
 });
 b.onLoad({filter:/server[\\/]firestoreBudget\.ts$/},()=>({loader:'js',contents:`
  export * from 'firebase/firestore';
  import {getDocsFromServer as realRead} from 'firebase/firestore';
  export const getDocsFromServer=async (...args)=>{const page=await realRead(...args);if(globalThis.__afterDeleteQuery)await globalThis.__afterDeleteQuery();return page;};
 `}));
 b.onLoad({filter:/server[\\/]redis\.ts$/},async({path})=>{
  const source=await readFile(path,'utf8'),names=[...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]),constants=[...source.matchAll(/export\s+const\s+(\w+)/g)].map(m=>m[1]);
  return {loader:'js',contents:[...names.map(name=>`export function ${name}(){throw Error('unexpected_redis_access');}`),...constants.map(name=>`export const ${name}=null;`)].join('\n')};
 });
}}]});
await writeFile(new URL('firebase.mjs',dir),built.outputFiles[0].text);
const {excluirLancamentosConfirmados}=await import(new URL('firebase.mjs',dir).href);
const rules="rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }";

test('real emulator transaction paginates and refuses a changed time',{skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082',timeout:60000},async()=>{
 const oldTarget=process.env.FIRESTORE_BACKEND_TARGET;delete process.env.FIRESTORE_BACKEND_TARGET;
 const env=await initializeTestEnvironment({projectId:'demo-delete-check',firestore:{rules}});
 try{
  await env.clearFirestore();const db=env.unauthenticatedContext().firestore();globalThis.__confirmedDeleteDb=db;
  const batch=writeBatch(db);batch.set(doc(db,'lancamentos','launch'),{id:'launch'});
  for(let i=0;i<401;i++)batch.set(doc(db,'tempos_operacao',`time-${String(i).padStart(3,'0')}`),{operadorId:'operator',loteId:'batch',duration:i});
  await batch.commit();
  const lote={operadorId:'operator',loteId:'batch',timestampConfirmacao:'2026-12-23T12:00:00Z'};
  const result=await excluirLancamentosConfirmados(['launch'],[lote]);assert.equal(result.length,401);
  assert.equal((await getDoc(doc(db,'lancamentos','launch'))).exists(),false);
  assert.equal((await getDoc(doc(db,'tempos_operacao','time-400'))).data().loteExcluido,true);
  await setDoc(doc(db,'lancamentos','new-launch'),{id:'new-launch'});
  await setDoc(doc(db,'tempos_operacao','raced-time'),{operadorId:'operator',loteId:'new-batch',duration:1});
  let updated=false;globalThis.__afterDeleteQuery=async()=>{if(!updated){updated=true;await setDoc(doc(db,'tempos_operacao','raced-time'),{operadorId:'operator',loteId:'new-batch',duration:2});}};
  await assert.rejects(excluirLancamentosConfirmados(['new-launch'],[{...lote,loteId:'new-batch'}]),/alterado durante a exclusão/);
  assert.equal((await getDoc(doc(db,'lancamentos','new-launch'))).exists(),true);
  assert.equal((await getDoc(doc(db,'tempos_operacao','raced-time'))).data().duration,2);
 }finally{delete globalThis.__afterDeleteQuery;delete globalThis.__confirmedDeleteDb;if(oldTarget===undefined)delete process.env.FIRESTORE_BACKEND_TARGET;else process.env.FIRESTORE_BACKEND_TARGET=oldTarget;await env.cleanup();}
});
