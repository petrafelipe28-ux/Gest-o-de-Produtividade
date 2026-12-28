// Restore ONLY into a new, self-owned loopback Redis child with persistence off.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import Redis from 'ioredis';
import {decryptRawSnapshot} from './cd-migration-raw-envelope.mjs';
import {verifySnapshotProof} from './cd-migration-snapshot-proof.mjs';
import {stable} from './cd-migration-reconcile.mjs';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function choosePort(){return new Promise((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(err=>err?reject(err):resolve(p));});});}
async function main(){
 const file=process.argv[2],binary=process.argv[3],password=process.env.CD_MIGRATION_ARCHIVE_PASSWORD;
 if(!file||!isAbsolute(file)||!binary||!isAbsolute(binary)||!password)throw Error('restore_configuration_missing');
 const encrypted=await readFile(file,'utf8');if(encrypted.length>300_000_000)throw Error('restore_archive_oversize');
 const snapshot=decryptRawSnapshot(JSON.parse(encrypted),password);verifySnapshotProof(snapshot);
 const secret=randomBytes(32).toString('hex'),port=await choosePort(),env={...process.env};delete env.CD_MIGRATION_ARCHIVE_PASSWORD;delete env.CD_MIGRATION_READ_ONLY_TOKEN;
 const child=spawn(binary,['-'],{stdio:['pipe','ignore','ignore'],windowsHide:true,env});
 child.stdin.on('error',()=>{});
 child.stdin.end(`bind 127.0.0.1\nprotected-mode yes\nport ${port}\nsave ""\nappendonly no\nrequirepass ${secret}\n`);
 let spawnError=null;child.on('error',e=>{spawnError=e;});let client;
 try{
  for(let i=0;i<80;i++){
   if(spawnError||child.exitCode!==null)throw Error('restore_server_start_failed');
   client=new Redis({host:'127.0.0.1',port,password:secret,lazyConnect:true,enableOfflineQueue:false,maxRetriesPerRequest:0,retryStrategy:null,connectTimeout:500});client.on('error',()=>{});
   try{await client.connect();if(await client.ping()==='PONG')break;}catch{client.disconnect();client=null;await sleep(100);}
  }
  if(!client)throw Error('restore_server_start_failed');
  if(await client.dbsize()!==0)throw Error('restore_target_not_empty');
  const strings={...snapshot.strings,...snapshot.partitions};let restoredStrings=0,restoredHashFields=0;
  for(const [key,value] of Object.entries(strings)){if(value===null)continue;if(typeof value!=='string')throw Error('restore_string_invalid');await client.set(key,value);restoredStrings++;}
  for(const [key,fields] of Object.entries(snapshot.hashes)){
   const entries=Object.entries(fields);for(let i=0;i<entries.length;i+=250){const chunk=entries.slice(i,i+250).flat();if(chunk.length)await client.hset(key,...chunk);restoredHashFields+=chunk.length/2;}
  }
  for(const [key,value] of Object.entries(strings))if(value!==null&&await client.get(key)!==value)throw Error('restore_string_mismatch');
  for(const [key,fields] of Object.entries(snapshot.hashes))if(stable(await client.hgetall(key))!==stable(fields))throw Error('restore_hash_mismatch');
  for(const key of snapshot.missing||[])if(await client.type(key)!=='none')throw Error('restore_missing_key_conflict');
  console.log(JSON.stringify({status:'isolated_restore_exact_content',snapshotRoot:'verified',restoredStrings,restoredHashes:Object.keys(snapshot.hashes).length,restoredHashFields,persistence:'disabled',sourceOrProductionWrites:0,ttlMetadata:'not_captured',domainReconciliation:'separate_audit_required'}));
 }finally{if(client)client.disconnect();if(child.exitCode===null&&!child.killed)child.kill();}
}
main().catch(error=>{const message=String(error?.message||'');console.error(/^[a-z_]+$/.test(message)?message:'isolated_restore_failed');process.exitCode=1;});
