import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {collection,doc,getDocs,runTransaction} from 'firebase/firestore';
import {stageIsolatedFirestoreEvent,claimFirestoreOutbox,dispatchFirestoreOutbox} from '../server/firestoreSharePointOutbox.ts';

test('isolated events survive concurrency and retries without overwriting prior orders',{skip:process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082',timeout:30000},async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-cd-isolation',firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}});
 const old=process.env.SHAREPOINT_MIGRATION_ISOLATED;
 try{
  await env.clearFirestore();const db=env.authenticatedContext('PLBc4nourMW6OsxipJWzVPop3Qg2').firestore(),api={doc,runTransaction};
  const first={pedido:'p1',chave_evento:'event-a',event:{pedido:'p1',n:1}},next={pedido:'p1',chave_evento:'event-b',event:{pedido:'p1',n:2}};
  const results=await Promise.all([stageIsolatedFirestoreEvent(db,api,first),stageIsolatedFirestoreEvent(db,api,first),stageIsolatedFirestoreEvent(db,api,next)]);
  assert.equal(results.filter(Boolean).length,2);assert.equal((await getDocs(collection(db,'_migration_quarantine'))).size,2);
  assert.equal(await stageIsolatedFirestoreEvent(db,api,first),false);
  await assert.rejects(stageIsolatedFirestoreEvent(db,api,{...first,event:{pedido:'p1',n:3}}),/identity_conflict/);
  process.env.SHAREPOINT_MIGRATION_ISOLATED='true';assert.equal(await claimFirestoreOutbox('p1'),null);assert.equal(await dispatchFirestoreOutbox('https://example.invalid',()=>true),0);
 }finally{if(old===undefined)delete process.env.SHAREPOINT_MIGRATION_ISOLATED;else process.env.SHAREPOINT_MIGRATION_ISOLATED=old;await env.cleanup();}
});
