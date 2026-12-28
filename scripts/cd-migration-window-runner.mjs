// One local capture attempt; never starts a second attempt or touches production settings.
import {spawn,spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const directory=fileURLToPath(new URL('.',import.meta.url));
function stopOwnedProcessTree(child){
 if(!child||child.exitCode!==null||child.signalCode!==null)return;
 if(process.platform==='win32'){
  const stopped=spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:10000});
  if(stopped.status!==0)child.kill();
 }
 else child.kill('SIGTERM');
}
export async function runWindowPhases(phases,{timeLimitMs,outputPath,onStatus=console.log}){
 if(!Array.isArray(phases)||!Number.isSafeInteger(timeLimitMs)||timeLimitMs<1)throw Error('window_configuration_invalid');
 const deadline=Date.now()+timeLimitMs;
 for(const phase of phases){
  const remaining=deadline-Date.now();
  if(remaining<=0||(phase.minimumRemainingMs&&remaining<phase.minimumRemainingMs)){
   onStatus(JSON.stringify({status:'window_stopped_before_phase',phase:phase.name,artifact:existsSync(outputPath)?'present_preserve_and_verify':'not_created',automaticRetry:false}));return false;
  }
  onStatus(JSON.stringify({status:'phase_started',phase:phase.name,remainingSeconds:Math.floor(remaining/1000)}));
  const env={...process.env};if(phase.removeReadToken)delete env.CD_MIGRATION_READ_ONLY_TOKEN;
  const child=spawn(process.execPath,phase.args,{stdio:'inherit',windowsHide:true,env});
  const result=await new Promise(resolve=>{
   let timedOut=false,interrupted=false,done=false;
   const timer=setTimeout(()=>{timedOut=true;stopOwnedProcessTree(child);},remaining);
   const interrupt=()=>{interrupted=true;stopOwnedProcessTree(child);};
   process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt);
   const finish=(code,failed)=>{if(done)return;done=true;clearTimeout(timer);process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',interrupt);resolve({code,timedOut,interrupted,failed});};
   child.once('error',()=>finish(null,true));child.once('close',code=>finish(code,false));
  });
  if(result.timedOut||result.interrupted||result.failed||result.code!==0){onStatus(JSON.stringify({status:result.timedOut?'window_deadline_reached':result.interrupted?'window_interrupted':'phase_failed',phase:phase.name,artifact:existsSync(outputPath)?'present_preserve_and_verify':'not_created',automaticRetry:false}));return false;}
 }
 onStatus(JSON.stringify({status:'window_capture_and_isolated_restore_finished',automaticRetry:false}));return true;
}
async function main(){
 const output=process.argv[2],redisBinary=process.argv[3];
 if(!output||!isAbsolute(output)||!redisBinary||!isAbsolute(redisBinary))throw Error('window_configuration_invalid');
 const phases=[
  {name:'capture',args:[join(directory,'cd-migration-capture.mjs'),'--capture']},
  {name:'audit',args:[join(directory,'cd-migration-audit.mjs'),output],removeReadToken:true},
  {name:'isolated_restore',args:[join(directory,'cd-migration-restore-isolated.mjs'),output,redisBinary],removeReadToken:true,minimumRemainingMs:60000}
 ];
 // End work 20 seconds before the authorized 30 minutes, leaving time to stop children.
 const ok=await runWindowPhases(phases,{timeLimitMs:29*60*1000+40000,outputPath:output});if(!ok)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('window_runner_failed');process.exitCode=1;});
