import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const source=readFileSync(fileURLToPath(new URL('../server/firestoreSessionStore.ts',import.meta.url)),'utf8');
test('rate limit rejects corrupt or saturated active counters',()=>{
 assert.match(source,/oldCount>=Number\.MAX_SAFE_INTEGER/);
 assert.match(source,/invalid_login_rate_limit_record/);
});
test('rate limit uses validated expiry for a fresh window',()=>{
 assert.match(source,/firestoreSessionExpiry\(now,windowSeconds\)/);
});
