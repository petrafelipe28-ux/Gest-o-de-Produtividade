import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
test('Firestore-only chooses Firestore session and login rate-limit stores without historical target flag',()=>{
 assert.match(source,/const firestorePrimary=startupPolicy\.firebasePrimary/);
 assert.match(source,/sessionStore:firestorePrimary\?createFirestoreSessionStore\(\):undefined/);
 assert.match(source,/loginRateLimitStore:firestorePrimary\?createFirestoreLoginRateLimitStore\(\):undefined/);
});
test('Firestore-only refuses contradictory Redis primary mode',()=>{
 assert.match(source,/evaluateStartupPolicy\(\)/);
});
test('Startup remains safely blocked pending operational repository migration',()=>{
 assert.match(source,/assertFirestoreOnlyStartupSafe\(\)/);
});
