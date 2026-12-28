import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertOutboxMigrationNotHeld,outboxClaimAllowed,stageIsolatedFirestoreEvent,ackFirestoreOutbox,renewFirestoreOutboxLease,failFirestoreOutbox} from '../server/firestoreSharePointOutbox.ts';
test('migration hold cannot be claimed or replaced by another stage operation',()=>{
 const held={status:'permanent',lastError:'migration_reconciliation_required',chave_evento:'fixture'};
 assert.equal(outboxClaimAllowed(held),false);assert.throws(()=>assertOutboxMigrationNotHeld(held),/migration_reconciliation_required/);
 assert.doesNotThrow(()=>assertOutboxMigrationNotHeld({status:'retry',lastError:'temporary'}));
});
test('isolation blocks acknowledgements and lease mutation before accessing Firestore',async()=>{
 const old=process.env.SHAREPOINT_MIGRATION_ISOLATED;process.env.SHAREPOINT_MIGRATION_ISOLATED='true';
 try{await assert.rejects(ackFirestoreOutbox('p','owner','key'),/isolation_active/);await assert.rejects(renewFirestoreOutboxLease('p','owner','key',1),/isolation_active/);await assert.rejects(failFirestoreOutbox('p','owner','key','error'),/isolation_active/);}
 finally{if(old===undefined)delete process.env.SHAREPOINT_MIGRATION_ISOLATED;else process.env.SHAREPOINT_MIGRATION_ISOLATED=old;}
});
test('isolation stage propagates storage failure without claiming success',async()=>{
 const api={doc:()=>({}),runTransaction:async()=>{throw Error('synthetic_storage_unavailable');}};
 await assert.rejects(stageIsolatedFirestoreEvent({},api,{pedido:'p',chave_evento:'e',event:{pedido:'p'}}),/synthetic_storage_unavailable/);
});
