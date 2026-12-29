import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readStagedOperationalArchive} from '../server/firestoreOperationalArchiveRead.ts';
import {encrypt} from '../scripts/cd-migration-operational-archive.mjs';
import {auditEncryptedArchive} from '../scripts/cd-migration-archive-audit.mjs';
import {migrationFixture} from '../scripts/cd-migration-self-test.mjs';
import {reconcile} from '../scripts/cd-migration-reconcile.mjs';

const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
const password='synthetic-archive-password-123456';
function fixture(){
 const original=migrationFixture(2).snapshot;
 const encrypted=encrypt(Buffer.from(JSON.stringify(original)),password);
 const chunks=encrypted.payload.match(/.{1,300000}/g)!;
 const digest=sha(encrypted.payload),root='_migration_operational_archive/'+digest;
 const data=new Map<string,unknown>([[root,{
  format:'operational-preliminary-v1',status:'preliminary_not_canonical',digest,
  salt:encrypted.salt,iv:encrypted.iv,tag:encrypted.tag,parts:chunks.length,capturedAt:new Date(0).toISOString()
 }]]);
 chunks.forEach((payload,i)=>data.set(root+'-p'+i,{payload,index:i,checksum:sha(payload)}));
 const reader={read:async(path:string)=>structuredClone(data.get(path)??null)};
 return {data,reader,digest,root};
}
test('encrypted staged archive restores and reconciles synthetic history without returning authority',async()=>{
 const f=fixture(),archive=await readStagedOperationalArchive(f.reader,f.digest);
 const audited=auditEncryptedArchive(archive,password);
 assert.equal(audited.authenticated,true);
 assert.equal(audited.importable,true);
 assert.equal(audited.reconciliation.selectedLaunches,2);
 assert.equal(audited.authorityReady,false);
 assert.equal(JSON.stringify(audited).includes('preserve-synthetic-hash'),false);
});
test('missing parts, reordered index, corrupted checksum and changed root fail closed',async()=>{
 for(const mode of ['missing','index','checksum','manifest'] as const){
  const f=fixture(),key=f.root+'-p0';
  if(mode==='missing')f.data.delete(key);
  if(mode==='index')f.data.set(key,{...(f.data.get(key) as object),index:1});
  if(mode==='checksum')f.data.set(key,{...(f.data.get(key) as object),checksum:'0'.repeat(64)});
  if(mode==='manifest')f.data.set(f.root,{...(f.data.get(f.root) as object),status:'canonical_verified'});
  await assert.rejects(readStagedOperationalArchive(f.reader,f.digest),/ARCHIVE_/);
 }
});
test('archive changes between passes abort with no partial result',async()=>{
 const f=fixture();let rootReads=0;
 const reader={read:async(path:string)=>{
  if(path===f.root&&++rootReads===2){
   f.data.set(f.root+'-p0',{...(f.data.get(f.root+'-p0') as object),payload:'corrupted'});
  }
  return structuredClone(f.data.get(path)??null);
 }};
 await assert.rejects(readStagedOperationalArchive(reader,f.digest),/ARCHIVE_PART_INVALID/);
});
test('a valid-looking but substituted part fails root digest integrity',async()=>{
 const f=fixture(),key=f.root+'-p0',part=f.data.get(key) as {payload:string;checksum:string;index:number};
 const swapped='A'+part.payload.slice(1);
 f.data.set(key,{...part,payload:swapped,checksum:sha(swapped)});
 await assert.rejects(readStagedOperationalArchive(f.reader,f.digest),/ARCHIVE_ROOT_MISMATCH/);
});
test('reject unbounded archive metadata before reading parts',async()=>{
 const f=fixture(),manifest=f.data.get(f.root) as object;
 f.data.set(f.root,{...manifest,parts:181});
 await assert.rejects(readStagedOperationalArchive(f.reader,f.digest),/ARCHIVE_MANIFEST_INVALID/);
});

test('archive content reconciles all six operational categories without exposing secrets',async()=>{
 const f=fixture(),archive=await readStagedOperationalArchive(f.reader,f.digest);
 const {snapshot}=migrationFixture(2);
 const entries=reconcile(snapshot).records;
 const names=['supervisores','separadores','lancamentos','tempos_operacao','tempos_ociosos','reinicios_produtividade'];
 const operational=Object.fromEntries(names.map(name=>[name,entries.filter((entry:{collection:string})=>entry.collection===name).map((entry:{data:unknown})=>entry.data)]));
 const report=auditEncryptedArchive(archive,password,operational);
 assert.equal(report.operationalComparison.complete,true);
 assert.equal(report.operationalComparison.matchingCollections,6);
 assert.equal(report.authorityReady,false);
 assert.equal(JSON.stringify(report).includes('preserve-synthetic-hash'),false);
 const corrupt={...operational,lancamentos:[{id:'launch-0',itens:999}]};
 const changed=auditEncryptedArchive(archive,password,corrupt);
 assert.equal(changed.operationalComparison.complete,false);
 assert.equal(changed.importable,false);
 assert.equal(changed.reconciliationError,'archive_operational_mismatch');
 assert.deepEqual(changed.operationalComparison.mismatchedCollections,['lancamentos']);
 assert.equal(changed.authorityReady,false);
 const missing=auditEncryptedArchive(archive,password,{...operational,supervisores:undefined});
 assert.equal(missing.operationalComparison.complete,false);
 assert.equal(missing.importable,false);
 assert.deepEqual(missing.operationalComparison.mismatchedCollections,['supervisores']);
});
