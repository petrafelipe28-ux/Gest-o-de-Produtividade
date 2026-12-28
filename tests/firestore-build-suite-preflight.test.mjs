import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectDependencies,summarizeInspection,REQUIRED_FOR_VALIDATION} from '../scripts/firestore-build-suite-preflight.mjs';
test('validation preflight covers build, lint, runtime and emulator test dependencies',()=>{
 for(const name of ['vite','esbuild','typescript','tsx','firebase','ioredis','@firebase/rules-unit-testing'])assert.ok(REQUIRED_FOR_VALIDATION.includes(name));
});
test('missing packages are reported as environment blockers, not application failures',()=>{
 const checks=inspectDependencies(['missing','present'],name=>{if(name==='missing')throw Object.assign(new Error('missing'),{code:'MODULE_NOT_FOUND'});return import.meta.filename;});
 assert.deepEqual(summarizeInspection(checks),{status:'BLOCKED_BY_DEPENDENCIES',missing:['missing'],ready:['present']});
});
test('incomplete package directories cannot pass readiness',()=>{
 const checks=inspectDependencies(['broken'],()=>'/not/a/real/module/entry.js');
 assert.deepEqual(checks,[{name:'broken',ready:false,reason:'entrypoint_missing'}]);
});
test('all resolved dependencies are eligible for build and suite execution',()=>{
 assert.equal(summarizeInspection([{name:'vite',ready:true},{name:'esbuild',ready:true}]).status,'READY_TO_RUN');
});
