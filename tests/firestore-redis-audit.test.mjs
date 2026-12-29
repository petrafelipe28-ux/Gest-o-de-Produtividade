import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import path from 'node:path';
const script=path.resolve(import.meta.dirname,'../scripts/firestore-redis-audit.mjs');
const report=()=>JSON.parse(execFileSync(process.execPath,[script,'--json'],{encoding:'utf8'}));
test('audit returns machine-readable actionable findings without touching production',()=>{
 const data=report();
 assert.equal(data.productionTouched,false);
 assert.ok(Array.isArray(data.findings));
 assert.ok(data.findings.every(x=>Number.isInteger(x.line)&&x.line>0));
 assert.ok(data.findings.every(x=>['critical','high','medium'].includes(x.severity)));
 assert.ok(data.inventory.some(x=>x.file==='server.ts'));
});
test('strict audit exit code reflects current critical blockers, not historical findings',()=>{
 const data=report();
 const result=spawnSync(process.execPath,[script,'--strict'],{encoding:'utf8'});
 const critical=data.findings.filter(x=>x.severity==='critical');
 assert.equal(result.status,critical.length?2:0);
 for(const item of critical)assert.match(result.stdout,new RegExp(item.id));
});
test('removed edit and delete guards do not regress',()=>{
 const ids=new Set(report().findings.map(x=>x.id));
 assert.equal(ids.has('FS-002'),false);
 assert.equal(ids.has('FS-003'),false);
});
test('audit reports the active Firestore-only startup blocker at its actual location',()=>{
 const blocker=report().findings.find(item=>item.id==='FS-001');
 assert.equal(blocker?.file,'server/firestoreStartupPolicy.ts');
 assert.equal(blocker?.severity,'critical');
});
