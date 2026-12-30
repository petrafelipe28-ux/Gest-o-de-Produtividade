import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,unlink,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {loadOrCreateFinalCheckpoint} from '../scripts/cd-migration-final-checkpoint.mjs';

test('encrypted checkpoint survives concurrent creation and restart and binds source and plan',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cd-final-checkpoint-test-')),file=join(dir,'checkpoint.json');
 const password='synthetic password for this isolated test',snapshot={format:'synthetic',secret:'fixture-only'},plan='a'.repeat(64),source={revision:'r1'};
 try{
  const [a,b]=await Promise.all([loadOrCreateFinalCheckpoint(file,password,snapshot,plan,source),loadOrCreateFinalCheckpoint(file,password,snapshot,plan,source)]);
  assert.equal(a.archiveId,b.archiveId);assert.deepEqual(await loadOrCreateFinalCheckpoint(file,password,snapshot,plan,source),a);
  assert.equal((await readFile(file,'utf8')).includes('fixture-only'),false);
  await assert.rejects(loadOrCreateFinalCheckpoint(file,password,snapshot,'b'.repeat(64),source),/final_checkpoint_mismatch/);
  await assert.rejects(loadOrCreateFinalCheckpoint(file,password,{...snapshot,secret:'changed'},plan,source),/final_checkpoint_mismatch/);
  await assert.rejects(loadOrCreateFinalCheckpoint(file,'wrong password long enough to pass validation',snapshot,plan,source),/final_checkpoint_decrypt_failed/);
  const tampered=JSON.parse(await readFile(file,'utf8'));tampered.payload+='a';await writeFile(file,JSON.stringify(tampered));
  await assert.rejects(loadOrCreateFinalCheckpoint(file,password,snapshot,plan,source),/final_checkpoint_mismatch/);
 }finally{await unlink(file).catch(()=>{});await rmdir(dir);}
});
