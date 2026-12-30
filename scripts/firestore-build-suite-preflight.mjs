#!/usr/bin/env node
import {createRequire} from 'node:module';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const require=createRequire(resolve(root,'package.json'));
const packageJson=JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'));
export const REQUIRED_FOR_BUILD=['vite','esbuild','typescript','firebase','ioredis','dotenv'];
export const REQUIRED_FOR_VALIDATION=[...REQUIRED_FOR_BUILD,'tsx','@firebase/rules-unit-testing'];
export function inspectDependencies(names=REQUIRED_FOR_VALIDATION,lookup=require.resolve){
 return names.map(name=>{
  try {
   const entry=lookup(name);
   return {name,ready:existsSync(entry),reason:existsSync(entry)?null:'entrypoint_missing'};
  } catch(error){
   return {name,ready:false,reason:error?.code==='MODULE_NOT_FOUND'?'module_not_found':'resolution_failed'};
  }
 });
}
export function summarizeInspection(results){
 const missing=results.filter(item=>!item.ready).map(item=>item.name);
 return {status:missing.length?'BLOCKED_BY_DEPENDENCIES':'READY_TO_RUN',missing,ready:results.filter(item=>item.ready).map(item=>item.name)};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const report={generatedAt:new Date().toISOString(),node:process.version,packageName:packageJson.name,checks:inspectDependencies()};
 report.summary=summarizeInspection(report.checks);
 console.log(JSON.stringify(report,null,2));
 if(report.summary.missing.length){
  console.error('VALIDATION_NOT_EXECUTED: dependencias ausentes/incompletas; nao confundir com falhas funcionais.');
  process.exitCode=2;
 }
}
