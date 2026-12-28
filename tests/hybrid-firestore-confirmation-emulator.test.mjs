import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDocFromServer,updateDoc,disableNetwork,enableNetwork} from 'firebase/firestore';

test('emulator: app confirmation persists and replays after client restart; offline read fails',
 {skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082',timeout:30000},async()=>{
 const dir=await mkdtemp(join(process.cwd(),'tests','.hybrid-confirmation-'));
 const compiled=await build({entryPoints:['server/lancamentoConfirmation.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'test-boundary',setup(b){
  b.onLoad({filter:/server[\\/]firebase\.ts$/},()=>({loader:'js',contents:'export const getFirestoreDb=()=>globalThis.__hybridEmulatorDb;'}));
  b.onLoad({filter:/server[\\/]firestoreBudget\.ts$/},()=>({loader:'js',contents:"export * from 'firebase/firestore';"}));
  b.onLoad({filter:/server[\\/]firestoreLaunchJournal\.ts$/},()=>({loader:'js',contents:'export const prepareLaunchJournal=async()=>null;export const applyLaunchJournal=()=>{};'}));
  b.onLoad({filter:/server[\\/]migrationAuthority\.ts$/},()=>({loader:'js',contents:'export const firebasePrimaryTarget=()=>false;'}));
  b.onLoad({filter:/server[\\/]dbUsage\.ts$/},()=>({loader:'js',contents:'export const recordDbUsage=()=>{};'}));
 }}]});
 const file=join(dir,'confirmation.mjs');await writeFile(file,compiled.outputFiles[0].text);
 const {commitLancamentoConfirmation,getLancamentoConfirmation}=await import(pathToFileURL(file).href);
 const env=await initializeTestEnvironment({projectId:'demo-hybrid-confirmation',firestore:{rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }"}});
 try{
  await env.clearFirestore();const db=env.unauthenticatedContext().firestore();globalThis.__hybridEmulatorDb=db;
  const row={id:'synthetic-launch',separador_id:'synthetic-operator',caixa:'C1',pedido:'123456789',itens:1};
  const identity={id:'synthetic_request_123456',fingerprint:'synthetic-fingerprint'};
  const first=await commitLancamentoConfirmation(identity,[row],{lancamento:row},async()=>[]);
  assert.equal(first.replayed,false);assert.equal((await getDocFromServer(doc(db,'lancamentos',row.id))).data().itens,1);
  await updateDoc(doc(db,'lancamentos',row.id),{itens:2});
  // A newly created SDK context reads committed data rather than local cache.
  const reopened=env.unauthenticatedContext().firestore();globalThis.__hybridEmulatorDb=reopened;
  assert.equal((await getLancamentoConfirmation(identity)).response.lancamento.itens,2);
  assert.equal((await commitLancamentoConfirmation(identity,[row],{lancamento:row},async()=>[])).replayed,true);
  await disableNetwork(reopened);
  await assert.rejects(getLancamentoConfirmation(identity));
  await enableNetwork(reopened);
  assert.equal((await getLancamentoConfirmation(identity)).response.lancamento.itens,2);
 }finally{delete globalThis.__hybridEmulatorDb;await env.cleanup();await rm(dir,{recursive:true,force:true});}
});
