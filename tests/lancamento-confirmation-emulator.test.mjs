import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {build} from 'esbuild';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc} from 'firebase/firestore';

const dir=new URL('./.confirmation-emulator-build/',import.meta.url);
await mkdir(dir,{recursive:true});
after(()=>rm(dir,{recursive:true,force:true}));
const bundle=await build({entryPoints:['server/lancamentoConfirmation.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,plugins:[{name:'emulator-boundary',setup(b){
 b.onLoad({filter:/firebase\.ts$/},()=>({loader:'js',contents:'export const getFirestoreDb=()=>globalThis.__confirmationEmulatorDb;'}));
 b.onLoad({filter:/firestoreBudget\.ts$/},()=>({loader:'js',contents:"export * from 'firebase/firestore';"}));
 b.onLoad({filter:/firestoreLaunchJournal\.ts$/},()=>({loader:'js',contents:'export const prepareLaunchJournal=async()=>null; export const applyLaunchJournal=()=>{};'}));
 b.onLoad({filter:/migrationAuthority\.ts$/},()=>({loader:'js',contents:'export const firebasePrimaryTarget=()=>false;'}));
 b.onLoad({filter:/dbUsage\.ts$/},()=>({loader:'js',contents:'export const recordDbUsage=()=>{};'}));
}}]});
await writeFile(new URL('confirmation.mjs',dir),bundle.outputFiles[0].text);
const {commitLancamentoConfirmation}=await import(new URL('confirmation.mjs',dir).href);
const rules="rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }";

test('emulator: simultaneous receipt replay and existing IDs cannot overwrite data', {skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082',timeout:30000}, async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-confirmation-isolated',firestore:{rules}});
 try{
  await env.clearFirestore();const db=env.unauthenticatedContext().firestore();globalThis.__confirmationEmulatorDb=db;
  const row={id:'launch-one',separador_id:'s1',caixa:'A',pedido:'123456789',itens:1};
  const identity={id:'same_confirmation_12345',fingerprint:'fingerprint'};
  const commit=()=>commitLancamentoConfirmation(identity,[row],{lancamento:row},async()=>[]);
  const results=await Promise.all([commit(),commit()]);
  assert.equal(results.filter(result=>result.replayed).length,1);
  assert.deepEqual((await getDoc(doc(db,'lancamentos',row.id))).data(),row);
  const other={id:'other_confirmation_1234',fingerprint:'other'};
  await assert.rejects(commitLancamentoConfirmation(other,[{...row,itens:9}],{},async()=>[]),/já existente/);
  assert.deepEqual((await getDoc(doc(db,'lancamentos',row.id))).data(),row);
  assert.equal((await getDoc(doc(db,'config',`confirmacao_lancamento_${other.id}`))).exists(),false);
  await setDoc(doc(db,'tempos_operacao','existing-time'),{sentinel:'preserved'});
  await assert.rejects(commitLancamentoConfirmation(other,[{...row,id:'launch-two'}],{},async()=>[{id:'existing-time',operadorId:'s1'}]),/já existente/);
  assert.deepEqual((await getDoc(doc(db,'tempos_operacao','existing-time'))).data(),{sentinel:'preserved'});
  assert.equal((await getDoc(doc(db,'lancamentos','launch-two'))).exists(),false);
 }finally{delete globalThis.__confirmationEmulatorDb;await env.cleanup();}
});
