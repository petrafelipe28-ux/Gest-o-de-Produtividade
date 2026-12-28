import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({entryPoints:['server/securityMiddleware.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createSecurity}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
test('Firestore mode never silently falls back to Redis for sessions or rate limiting',()=>{
 const base={redis:()=>{throw Error('redis touched');},findUser:()=>undefined,secret:'synthetic-secret-long-enough-for-test',origin:'https://example.invalid',production:true,firestorePrimary:true};
 assert.throws(()=>createSecurity(base),/FIRESTORE_SECURITY_STORES_REQUIRED/);
 assert.throws(()=>createSecurity({...base,sessionStore:{}}),/FIRESTORE_SECURITY_STORES_REQUIRED/);
 assert.throws(()=>createSecurity({...base,loginRateLimitStore:{}}),/FIRESTORE_SECURITY_STORES_REQUIRED/);
 assert.throws(()=>createSecurity({...base,sessionStore:{},loginRateLimitStore:{}}),/FIRESTORE_SECURITY_STORES_REQUIRED/);
 assert.doesNotThrow(()=>createSecurity({...base,sessionStore:{get(){},set(){},del(){}},loginRateLimitStore:{consume(){}}}));
});
