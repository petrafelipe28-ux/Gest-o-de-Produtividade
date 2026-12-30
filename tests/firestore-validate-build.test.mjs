import test from 'node:test';
import assert from 'node:assert/strict';
import {runBuildGate,BUILD_STAGES} from '../scripts/firestore-validate-build.mjs';
const ready=BUILD_STAGES.map(({command})=>({name:command,ready:true}));
test('missing dependency blocks before invoking tools',()=>{
 let called=0;
 const result=runBuildGate({inspection:[{name:'vite',ready:false}],runner:()=>{called++;return {status:0}}});
 assert.equal(result.status,'BLOCKED_BY_DEPENDENCIES');assert.equal(called,0);
});
test('runs TypeScript, Vite, esbuild in order and reports success only after all pass',()=>{
 const calls=[];const result=runBuildGate({inspection:ready,checkBinaries:()=>true,runner:(bin,args)=>{calls.push([bin,args]);return {status:0,stdout:'ok'}}});
 assert.equal(result.status,'BUILD_PASSED');assert.equal(calls.length,3);
 assert.deepEqual(result.stages.map(s=>s.name),['typescript','frontend','backend']);
});
test('stops at TypeScript failure',()=>{
 let called=0;const result=runBuildGate({inspection:ready,checkBinaries:()=>true,runner:()=>{called++;return {status:2,stderr:'TS error'}}});
 assert.equal(result.status,'BUILD_FAILED');assert.equal(called,1);assert.match(result.stages[0].stderr,/TS error/);
});
test('stops at Vite failure without running esbuild',()=>{
 let called=0;const result=runBuildGate({inspection:ready,checkBinaries:()=>true,runner:()=>({status:++called===2?1:0})});
 assert.equal(result.status,'BUILD_FAILED');assert.equal(called,2);
});
test('spawn error is never treated as success',()=>{
 const result=runBuildGate({inspection:ready,checkBinaries:()=>true,runner:()=>({status:null,error:new Error('ENOENT')})});
 assert.equal(result.status,'BUILD_FAILED');assert.match(result.stages[0].error,/ENOENT/);
});

test('missing compiler executable blocks build even when package resolves',()=>{
 let called=0;const result=runBuildGate({inspection:ready,checkBinaries:()=>false,runner:()=>{called++;return {status:0}}});
 assert.equal(result.status,'BLOCKED_BY_DEPENDENCIES');assert.equal(called,0);
 assert.ok(result.missing.includes('vite (bin)'));
});
test('production build requirements exclude test-only harness',async()=>{
 const {REQUIRED_FOR_BUILD,REQUIRED_FOR_VALIDATION}=await import('../scripts/firestore-build-suite-preflight.mjs');
 assert.ok(!REQUIRED_FOR_BUILD.includes('@firebase/rules-unit-testing'));
 assert.ok(REQUIRED_FOR_VALIDATION.includes('@firebase/rules-unit-testing'));
});
