import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validFirestoreSessionRefresh} from '../server/firestoreSessionStore.ts';
const initial={userId:'supervisor',credentialVersion:'v1',issuedAt:1000,lastActivity:1100};
test('refresh preserva identidade e emissão, permitindo somente atividade monotônica',()=>{
 assert.equal(validFirestoreSessionRefresh(initial,{...initial,lastActivity:1200}),true);
 assert.equal(validFirestoreSessionRefresh(initial,initial),true);
 for(const next of [
  {...initial,userId:'outro'},
  {...initial,credentialVersion:'v2'},
  {...initial,issuedAt:1001},
  {...initial,lastActivity:1099},
 ])assert.equal(validFirestoreSessionRefresh(initial,next),false);
});
test('refresh rejeita registro persistido incompleto ou corrompido',()=>{
 for(const bad of [null,{}, {...initial,lastActivity:NaN}, {...initial,issuedAt:-1}])
  assert.equal(validFirestoreSessionRefresh(bad,initial),false);
});
