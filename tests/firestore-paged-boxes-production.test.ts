import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pagedBoxesProductionRequested} from '../server/firestorePagedBoxes.ts';
const env=()=>({FIRESTORE_PAGED_BOXES_PRODUCTION:'true',FIRESTORE_ONLY:'true',
 FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_ALLOW_CLOUD:'true',
 FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_BACKEND_DATABASE_ID:'(default)',
 FIRESTORE_BACKEND_UID:'1BpEc97g8WRY2aFzvomjwX1BPso2',FIRESTORE_BACKEND_API_KEY:'test-key'});
test('published production boxes can be selected with exact target',()=>{
 assert.equal(pagedBoxesProductionRequested(env() as NodeJS.ProcessEnv),true);
 const automatic=env();delete (automatic as Record<string,unknown>).FIRESTORE_PAGED_BOXES_PRODUCTION;
 assert.equal(pagedBoxesProductionRequested(automatic as NodeJS.ProcessEnv),true);
 assert.equal(pagedBoxesProductionRequested({} as NodeJS.ProcessEnv),false);
});
test('production box manifest refuses emulator and incorrect target',()=>{
 for(const change of [{FIRESTORE_BACKEND_UID:'PLBc4nourMW6OsxipJWzVPop3Qg2'},{FIRESTORE_ONLY:'false'},{FIRESTORE_BACKEND_PROJECT_ID:'other'},
  {FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082'},{FIRESTORE_BACKEND_ALLOW_CLOUD:'false'}]){
  assert.throws(()=>pagedBoxesProductionRequested({...env(),...change} as NodeJS.ProcessEnv),
   /FIRESTORE_PAGED_BOXES_PRODUCTION_TARGET_INVALID/);
 }
});
