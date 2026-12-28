import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes,scryptSync} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {auditEncryptedArchive} from '../scripts/cd-migration-archive-audit.mjs';
import {migrationFixture} from '../scripts/cd-migration-self-test.mjs';
import {encrypt} from '../scripts/cd-migration-operational-archive.mjs';

test('actual exporter and reader interoperate across seven synthetic parts',()=>{
 const {snapshot}=migrationFixture(),password='synthetic known password Á Ω 🔒  ';
 snapshot.syntheticPadding=randomBytes(1_460_000).toString('base64');
 const exported=encrypt(Buffer.from(JSON.stringify(snapshot)),password),parts=exported.payload.match(/.{1,300000}/g);
 assert.equal(parts.length,7);
 const checksums=parts.map(p=>createHash('sha256').update(p).digest('hex'));
 const payload=parts.join(''),digest=createHash('sha256').update(payload).digest('hex');
 assert(parts.every((p,i)=>createHash('sha256').update(p).digest('hex')===checksums[i]));
 const archive={...exported,payload,digest},result=auditEncryptedArchive(archive,password);
 assert.equal(result.authenticated,true);assert.equal(result.counts.supervisores,1);
 assert.throws(()=>auditEncryptedArchive(archive,password.trim()),/archive_authentication_failed/);
 for(const field of ['salt','iv','tag']){
  const value=archive[field],changed=(value[0]==='0'?'1':'0')+value.slice(1);
  assert.throws(()=>auditEncryptedArchive({...archive,[field]:changed},password),/archive_authentication_failed/);
 }
 assert.throws(()=>auditEncryptedArchive({...archive,payload:parts.slice().reverse().join('')},password),/archive_metadata_invalid/);
});

test('archive audit authenticates content, returns counts only, and rejects tampering',()=>{
 const {snapshot}=migrationFixture(),password='synthetic-only-password-2026-1234',salt=randomBytes(16),iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv),payload=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(snapshot)))),cipher.final()]).toString('base64');
 const input={payload,salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),digest:createHash('sha256').update(payload).digest('hex')};
 const result=auditEncryptedArchive(input,password);assert.equal(result.authenticated,true);assert.equal(result.authorityReady,false);assert.equal(result.counts.supervisores,1);
 assert(!JSON.stringify(result).includes('preserve-synthetic-hash'));
 assert.throws(()=>auditEncryptedArchive(input,'wrong-password-long-enough-2026'),/archive_authentication_failed/);
 assert.throws(()=>auditEncryptedArchive({...input,payload:payload+'a'},password),/archive_metadata_invalid/);
});

test('authenticated but incomplete archive reports absent essential sources without exposing values',()=>{
 const {snapshot}=migrationFixture(),password='synthetic-only-password-2026-1234',salt=randomBytes(16),iv=randomBytes(12);
 delete snapshot.strings['upstash:supervisores'];
 const cipher=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv),payload=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(snapshot)))),cipher.final()]).toString('base64');
 const result=auditEncryptedArchive({payload,salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),digest:createHash('sha256').update(payload).digest('hex')},password);
 assert.equal(result.authenticated,true);assert.equal(result.importable,false);assert.equal(result.state.supervisores,'absent');assert.equal(result.counts.supervisores,null);assert.equal(result.reconciliationError,'source_array_missing');
});
