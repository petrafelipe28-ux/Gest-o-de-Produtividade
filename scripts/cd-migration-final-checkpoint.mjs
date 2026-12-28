// Local encrypted checkpoint. No network, no plaintext on disk and no authority changes.
import {createCipheriv,createDecipheriv,randomBytes,scryptSync} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {open,readFile,link,unlink,lstat} from 'node:fs/promises';
import {isAbsolute,dirname,join} from 'node:path';
import {stable,digest} from './cd-migration-reconcile.mjs';

export async function loadOrCreateFinalCheckpoint(file,password,snapshot,planId,source){
 if(!isAbsolute(file||'')||typeof password!=='string'||password.length<24||!/^[a-f0-9]{64}$/.test(planId||''))throw Error('final_checkpoint_config_invalid');
 const raw=Buffer.from(stable(snapshot)),sourceDigest=digest(raw),binding=digest(stable({sourceDigest,planId,source}));
 async function read(){
  const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>130_000_000)throw Error('final_checkpoint_invalid');
  const value=JSON.parse(await readFile(file,'utf8'));
  if(value.version!==1||value.binding!==binding||value.sourceDigest!==sourceDigest||value.planId!==planId||!/^[a-f0-9]{32}$/.test(value.salt||'')||!/^[a-f0-9]{24}$/.test(value.iv||'')||!/^[a-f0-9]{32}$/.test(value.tag||'')||typeof value.payload!=='string'||digest(value.payload)!==value.archiveId)throw Error('final_checkpoint_mismatch');
  try{
   const decipher=createDecipheriv('aes-256-gcm',scryptSync(password,Buffer.from(value.salt,'hex'),32),Buffer.from(value.iv,'hex'));
   decipher.setAuthTag(Buffer.from(value.tag,'hex'));
   if(!gunzipSync(Buffer.concat([decipher.update(Buffer.from(value.payload,'base64')),decipher.final()]),{maxOutputLength:80_000_000}).equals(raw))throw Error('mismatch');
  }catch{throw Error('final_checkpoint_decrypt_failed');}
  return value;
 }
 try{return await read();}catch(error){if(error.code!=='ENOENT')throw error;}
 const salt=randomBytes(16),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv);
 const payload=Buffer.concat([cipher.update(gzipSync(raw)),cipher.final()]).toString('base64');
 const checkpoint={version:1,binding,sourceDigest,planId,archiveId:digest(payload),salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),payload};
 const temp=join(dirname(file),`.migration-checkpoint-${randomBytes(16).toString('hex')}.tmp`);
 let handle;
 try{
  handle=await open(temp,'wx',0o600);await handle.writeFile(JSON.stringify(checkpoint),'utf8');await handle.sync();await handle.close();handle=undefined;
  try{await link(temp,file);}catch(error){if(error.code!=='EEXIST')throw error;}
 }finally{if(handle)await handle.close();await unlink(temp).catch(()=>{});}
 return read();
}
