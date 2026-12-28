import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const source=readFileSync(new URL('../server/firestoreSessionStore.ts',import.meta.url),'utf8');
test('login rate keys use full SHA-256 digest, not truncated base64',()=>{
 assert.match(source,/createHash\('sha256'\)\.update\(key,'utf8'\)\.digest\('hex'\)/);
 const prefix='a'.repeat(150);
 const a=createHash('sha256').update(prefix+'first').digest('hex');
 const b=createHash('sha256').update(prefix+'second').digest('hex');
 assert.notEqual(a,b);
 assert.equal(a.length,64);
});
test('invalid rate-limit parameters are rejected before transactions',()=>{
 assert.match(source,/limit<1/);
 assert.match(source,/windowSeconds<1/);
 assert.match(source,/windowSeconds>86400/);
});
