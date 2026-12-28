import {createCipheriv,createDecipheriv,randomBytes,scryptSync} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';

// Local backup format; caller controls storage and must not log plaintext.
export function encryptRawSnapshot(snapshot,password){
 if(typeof password!=='string'||password.length<24)throw Error('archive_password_invalid');
 const salt=randomBytes(16),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv);
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(snapshot),'utf8'),cipher.final()]);
 return {format:'cd-raw-v1',salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('base64')};
}
export function decryptRawSnapshot(archive,password){
 if(archive?.format!=='cd-raw-v1'||typeof password!=='string'||password.length<24||!/^[a-f0-9]{32}$/.test(archive.salt||'')||!/^[a-f0-9]{24}$/.test(archive.iv||'')||!/^[a-f0-9]{32}$/.test(archive.tag||'')||typeof archive.ciphertext!=='string')throw Error('archive_metadata_invalid');
 const cipher=createDecipheriv('aes-256-gcm',scryptSync(password,Buffer.from(archive.salt,'hex'),32),Buffer.from(archive.iv,'hex'));
 cipher.setAuthTag(Buffer.from(archive.tag,'hex'));
 return JSON.parse(Buffer.concat([cipher.update(Buffer.from(archive.ciphertext,'base64')),cipher.final()]).toString('utf8'));
}
export function writeVerifiedRawSnapshot(out,snapshot,password){
 const envelope=encryptRawSnapshot(snapshot,password),serialized=JSON.stringify(envelope),original=JSON.stringify(snapshot);
 if(JSON.stringify(decryptRawSnapshot(envelope,password))!==original)throw Error('archive_prewrite_verification_failed');
 writeFileSync(out,serialized,{flag:'wx',mode:0o600});
 const saved=readFileSync(out,'utf8');
 if(saved!==serialized||JSON.stringify(decryptRawSnapshot(JSON.parse(saved),password))!==original)throw Error('archive_readback_verification_failed');
 return saved;
}
