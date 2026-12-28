import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertFinalizationComplete,createOrVerifyArchiveDocument,assertSharePointSourceSafe,assertAuthorizedBoxScope} from '../scripts/cd-migration-finalize.mjs';

test('live overlay cannot be imported through full scope',()=>{
 assert.throws(()=>assertAuthorizedBoxScope('full'),/current_overlay_excluded_from_scope/);
 assert.throws(()=>assertAuthorizedBoxScope('reduced-authorized'),/migration_scope_or_destination_not_confirmed/);
 assert.doesNotThrow(()=>assertAuthorizedBoxScope('empty-authorized'));
});

test('authority publication rejects incomplete windows and incomplete readback',()=>{
 const valid={complete:true,documents:260,verified:260,committed:11,resumed:249};
 assert.doesNotThrow(()=>assertFinalizationComplete(valid,260));
 for(const patch of [{complete:false},{verified:259},{documents:259},{committed:10},{resumed:-1},{}]){
  const candidate=Object.keys(patch).length?{...valid,...patch}:null;
  assert.throws(()=>assertFinalizationComplete(candidate,260),/finalization_incomplete/);
 }
 assert.throws(()=>assertFinalizationComplete(valid,0),/finalization_incomplete/);
 assert.throws(()=>assertFinalizationComplete({...valid,reusedVerification:100},260),/destination_stability_unverified/);
});
test('archiving pending SharePoint events or unknown ACKs is not a safe cutover',()=>{
 const outbox='sharepoint:pedidos:outbox:v1',ack='sharepoint:pedidos:ack:v1';
 assert.throws(()=>assertSharePointSourceSafe({hashes:{}}),/sharepoint_source_state_unverified/);
 assert.throws(()=>assertSharePointSourceSafe({hashes:{[outbox]:{entries:[['synthetic','{}']]},[ack]:{entries:[]}}}),/sharepoint_pending_migration_required/);
 assert.throws(()=>assertSharePointSourceSafe({hashes:{[outbox]:{entries:[]},[ack]:{entries:[['synthetic','{}']]}}}),/sharepoint_pending_migration_required/);
 assert.doesNotThrow(()=>assertSharePointSourceSafe({hashes:{[outbox]:{entries:[]},[ack]:{entries:[]}}}));
});
test('archive create-only recovery handles lost responses without overwriting mismatches',async()=>{
 let saved=null,commits=0;const io={get:async()=>saved,commit:async body=>{commits++;assert.equal(body.writes[0].currentDocument.exists,false);saved={fields:body.writes[0].update.fields};throw Error('lost_response');}};
 await createOrVerifyArchiveDocument('synthetic',{payload:'fixture',index:0},io);
 await createOrVerifyArchiveDocument('synthetic',{payload:'fixture',index:0},io);
 assert.equal(commits,1);await assert.rejects(createOrVerifyArchiveDocument('synthetic',{payload:'different',index:0},io),/archive_existing_conflict/);
 saved=null;io.commit=async()=>{throw Error('offline');};await assert.rejects(createOrVerifyArchiveDocument('synthetic',{payload:'fixture',index:0},io),/archive_commit_uncertain/);
});
