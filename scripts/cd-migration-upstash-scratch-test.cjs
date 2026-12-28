// Explicit synthetic-only provider experiment. Never use operational credentials/data.
const {randomUUID,randomBytes}=require('node:crypto');
const agent={'User-Agent':'codex'},fixture=randomBytes(24).toString('hex');
let endpoint,rootToken,adminToken,consoleUrl,restricted=false,phase='provision';
async function command(token,cmd){const r=await fetch(endpoint,{method:'POST',headers:{...agent,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(cmd),signal:AbortSignal.timeout(15000)});const b=await r.json();return {status:r.status,ok:r.ok&&!b.error,result:b.result,error:typeof b.error==='string'?b.error.split(token).join('[redacted]').split(fixture).join('[redacted]').replace(/>[A-Za-z0-9+/=_-]+/g,'>[redacted]').slice(0,120):null};}
async function main(){
 const id=process.argv[2]||randomUUID();const r=await fetch('https://upstash.com/start-redis',{method:'POST',headers:{...agent,'Idempotency-Key':id},signal:AbortSignal.timeout(20000)});if(!r.ok){console.log(JSON.stringify({status:'scratch_provision_failed',http:r.status}));return;}const md=await r.text();phase='parse';
 const line=label=>md.split(/\r?\n/).find(x=>x.toLowerCase().includes('**'+label.toLowerCase()+':**'))||'';
 const val=label=>{const item=line(label);return (item.match(/`([^`]+)`/)||[])[1]||item.split('**').at(-1).trim().split(/\s+/)[0];};endpoint=val('Endpoint');rootToken=val('Token');
 const consoleLine=md.split(/\r?\n/).find(x=>/console/i.test(x)&&/https:\/\//.test(x))||'';consoleUrl=(consoleLine.match(/https:\/\/[^\s)>`]+/)||[])[0]||null;
 if(!endpoint||!rootToken)throw Error('scratch_response_unrecognized');if(!endpoint.startsWith('https://'))endpoint='https://'+endpoint;phase='acl';
 console.log(JSON.stringify({status:'scratch_created',expires:'3_days',consoleUrl,syntheticOnly:true}));
 let x=await command(rootToken,['ACL','GENTOKEN','testadmin',fixture]);if(!x.ok||typeof x.result!=='string'){console.log(JSON.stringify({status:'blocked_admin_token',http:x.status,error:x.error}));return;}adminToken=x.result;
 x=await command(rootToken,['ACL','SETUSER','testadmin','reset','on','>'+adminToken,'~*','+@all']);if(!x.ok){console.log(JSON.stringify({status:'blocked_create_admin',http:x.status,error:x.error}));return;}
 x=await command(adminToken,['ACL','USERS']);if(!x.ok){console.log(JSON.stringify({status:'blocked_recovery_auth',http:x.status,error:x.error}));return;}
 x=await command(rootToken,['SET','synthetic:fence','before']);if(!x.ok)throw Error('scratch_seed_failed');
 x=await command(adminToken,['ACL','SETUSER','default','-@all','+get','+type','+hscan','+hlen','+hmget','+ping']);if(!x.ok){console.log(JSON.stringify({status:'blocked_apply_fence',http:x.status,error:x.error}));return;}restricted=true;
 const write=await command(rootToken,['SET','synthetic:fence','after']);const lua=await command(rootToken,['EVAL',"return redis.call('SET',KEYS[1],ARGV[1])",'1','synthetic:fence','lua']);const read=await command(rootToken,['GET','synthetic:fence']);
 console.log(JSON.stringify({status:'fence_probe',directWriteDenied:!write.ok,luaDenied:!lua.ok,readAllowed:read.ok,contentPreserved:read.result==='before'}));
} 
main().catch(()=>{console.log(JSON.stringify({status:'scratch_experiment_failed',phase}));process.exitCode=1;}).finally(async()=>{if(restricted&&adminToken){try{const x=await command(adminToken,['ACL','SETUSER','default','+@all']);const verify=await command(rootToken,['SET','synthetic:fence','restored']);console.log(JSON.stringify({status:'reversal_probe',policyRestored:x.ok,writeRestored:verify.ok}));if(!x.ok||!verify.ok)process.exitCode=1;}catch{console.log(JSON.stringify({status:'reversal_unverified'}));process.exitCode=1;}}});
