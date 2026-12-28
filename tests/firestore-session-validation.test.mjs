import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateFirestoreSessionRecord,firestoreSessionExpiry} from '../server/firestoreSessionStore.ts';
const valid={userId:'sup_1',credentialVersion:'v1',issuedAt:100,lastActivity:110};
test('registro válido preserva somente campos esperados',()=>{
 assert.deepEqual(validateFirestoreSessionRecord({...valid,untrusted:'ignored'}),valid);
});
test('registro ausente, incompleto ou com identidade vazia é rejeitado',()=>{
 for(const bad of [null,{}, {...valid,userId:''},{...valid,credentialVersion:' '}, {...valid,lastActivity:NaN}])
  assert.throws(()=>validateFirestoreSessionRecord(bad),/invalid_session_record/);
});
test('sessão com atividade anterior à emissão é rejeitada',()=>{
 assert.throws(()=>validateFirestoreSessionRecord({...valid,lastActivity:99}),/invalid_session_record/);
});
test('TTL válido calcula expiração em milissegundos',()=>{
 assert.equal(firestoreSessionExpiry(1000,60),61000);
});
test('TTL inválido ou com overflow é rejeitado',()=>{
 for(const ttl of [0,-1,1.5,86401,Number.MAX_SAFE_INTEGER])
  assert.throws(()=>firestoreSessionExpiry(1000,ttl),/invalid_session_ttl/);
 assert.throws(()=>firestoreSessionExpiry(Number.MAX_SAFE_INTEGER-100,60),/invalid_session_ttl/);
});
