import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {createSnapshotProof} from '../scripts/cd-migration-snapshot-proof.mjs';
import {writeVerifiedRawSnapshot} from '../scripts/cd-migration-raw-envelope.mjs';

test('isolated restore starts its own Redis and compares captured values',{skip:!process.env.CD_TEST_REDIS_BINARY,timeout:30000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cd-restore-fixture-')),file=join(dir,'fixture.enc'),password='synthetic-fixture-only-restore-2026';
 try{
  const snapshot={version:1,strings:{one:'synthetic'},partitions:{two:'[]'},missing:['absent'],hashes:{'base:caixas:v2':{__revision:'base',__count:'1','box:id':'{}'},'base:caixas:redis_primary:v1':{__revision:'overlay',__count:'1',__source_revision:'base',__receipts:'1','box:code':'{}','receipt:id':'{}'},'upstash:lancamentos:contingencia:v1':{__revision:'j'}}};
  snapshot.integrity=createSnapshotProof(snapshot);writeVerifiedRawSnapshot(file,snapshot,password);
  const {stdout}=await promisify(execFile)(process.execPath,['scripts/cd-migration-restore-isolated.mjs',file,process.env.CD_TEST_REDIS_BINARY],{env:{...process.env,CD_MIGRATION_ARCHIVE_PASSWORD:password},timeout:25000});
  const result=JSON.parse(stdout);assert.equal(result.status,'isolated_restore_exact_content');assert.equal(result.restoredStrings,2);assert.equal(result.restoredHashes,3);assert.equal(result.ttlMetadata,'not_captured');
 }finally{await rm(dir,{recursive:true,force:true});}
});
