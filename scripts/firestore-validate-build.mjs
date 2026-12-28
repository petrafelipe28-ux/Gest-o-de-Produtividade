#!/usr/bin/env node
// Build gate: never report a green build when dependencies or any stage are missing.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {inspectDependencies,summarizeInspection,REQUIRED_FOR_BUILD} from './firestore-build-suite-preflight.mjs';

export const BUILD_STAGES=[
 {name:'typescript',command:'tsc',args:['--noEmit']},
 {name:'frontend',command:'vite',args:['build']},
 {name:'backend',command:'esbuild',args:['server.ts','--bundle','--platform=node','--format=cjs','--packages=external','--sourcemap','--outfile=dist/server.cjs']},
];
export function runBuildGate({inspection=inspectDependencies(REQUIRED_FOR_BUILD),runner=spawnSync,root=resolve(fileURLToPath(new URL('..',import.meta.url))),checkBinaries=existsSync}={}){
 const dependencies=summarizeInspection(inspection);
 const missingBinaries=BUILD_STAGES.filter(stage=>!checkBinaries(resolve(root,'node_modules','.bin',process.platform==='win32'?`${stage.command}.cmd`:stage.command))).map(stage=>`${stage.command} (bin)`);
 const missing=[...dependencies.missing,...missingBinaries];
 if(missing.length)return {status:'BLOCKED_BY_DEPENDENCIES',missing,stages:[]};
 const stages=[];
 for(const stage of BUILD_STAGES){
  const executable=resolve(root,'node_modules','.bin',process.platform==='win32'?`${stage.command}.cmd`:stage.command);
  const result=runner(executable,stage.args,{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024});
  const passed=result.status===0 && !result.error && !result.signal;
  stages.push({name:stage.name,status:passed?'PASS':'FAIL',exitCode:result.status,signal:result.signal||null,error:result.error?.message||null,output:(result.stdout||'').slice(-5000),stderr:(result.stderr||'').slice(-5000)});
  if(!passed)return {status:'BUILD_FAILED',missing:[],stages};
 }
 return {status:'BUILD_PASSED',missing:[],stages};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=runBuildGate();
 console.log(JSON.stringify(result,null,2));
 process.exitCode=result.status==='BUILD_PASSED'?0:result.status==='BLOCKED_BY_DEPENDENCIES'?2:1;
}
