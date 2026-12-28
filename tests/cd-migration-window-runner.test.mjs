import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runWindowPhases} from '../scripts/cd-migration-window-runner.mjs';

test('deadline stops one attempt, preserves artifact and never starts next phase',{timeout:10000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cd-window-test-')),artifact=join(dir,'existing.enc'),marker=join(dir,'marker');
 try{
  await writeFile(artifact,'preserve');const statuses=[];
  const phases=[{name:'slow',args:['-e','setInterval(() => {}, 1000)']},{name:'never',args:['-e',`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'started')`]}];
  const ok=await runWindowPhases(phases,{timeLimitMs:500,outputPath:artifact,onStatus:x=>statuses.push(JSON.parse(x))});
  assert.equal(ok,false);assert(statuses.some(x=>x.status==='window_deadline_reached'&&x.artifact==='present_preserve_and_verify'));
  assert.equal(await readFile(artifact,'utf8'),'preserve');await assert.rejects(readFile(marker));
 }finally{await rm(dir,{recursive:true,force:true});}
});
