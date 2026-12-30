import {test} from 'node:test';
import assert from 'node:assert/strict';
import {safeFirebaseReason} from '../server/firestoreIdentityDiagnostics.ts';

test('startup diagnostics preserve known Firestore budget reasons without exposing messages',()=>{
 for(const code of ['FIRESTORE_USAGE_UNKNOWN','FIRESTORE_LEDGER_UNAVAILABLE','FIRESTORE_BUDGET','FIRESTORE_CIRCUIT_OPEN','FIRESTORE_DAY_CHANGED','FIRESTORE_UNBOUNDED','FIRESTORE_SUSPENDED']){
  assert.equal(safeFirebaseReason({code,message:'private backend details'}),code);
 }
});

test('startup diagnostics redact unknown error codes and private messages',()=>{
 assert.equal(safeFirebaseReason({code:'GOOGLE_SERVICE_ACCOUNT_JSON_PRIVATE',message:'private key'}),'dependency_error');
 assert.equal(safeFirebaseReason(new Error('private key')),'dependency_error');
});
