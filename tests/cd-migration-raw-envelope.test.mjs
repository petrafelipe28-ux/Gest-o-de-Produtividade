import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decryptRawSnapshot,writeVerifiedRawSnapshot} from '../scripts/cd-migration-raw-envelope.mjs';

test('new local encrypted backup authenticates after readback and never replaces an earlier archive',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cd-synthetic-backup-'));
 try{
  const existing=join(dir,'existing.enc'),created=join(dir,'new.enc'),password='synthetic test password Á 2026  ';
  await writeFile(existing,'previous archive');
  const snapshot={version:1,status:'raw-unreconciled',strings:{fixture:'synthetic'},hashes:{},partitions:{},missing:[]};
  assert.throws(()=>writeVerifiedRawSnapshot(existing,snapshot,password),{code:'EEXIST'});
  assert.equal(await readFile(existing,'utf8'),'previous archive');
  writeVerifiedRawSnapshot(created,snapshot,password);
  const saved=JSON.parse(await readFile(created,'utf8'));
  assert.deepEqual(decryptRawSnapshot(saved,password),snapshot);
  assert.throws(()=>decryptRawSnapshot(saved,password.trim()));
  saved.tag=(saved.tag[0]==='0'?'1':'0')+saved.tag.slice(1);
  assert.throws(()=>decryptRawSnapshot(saved,password));
 }finally{await rm(dir,{recursive:true,force:true});}
});
