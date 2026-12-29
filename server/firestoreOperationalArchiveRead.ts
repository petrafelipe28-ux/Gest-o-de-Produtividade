import {createHash} from 'node:crypto';

const sha256=(text:string)=>createHash('sha256').update(text).digest('hex');
const digestPattern=/^[a-f0-9]{64}$/;
const hex=(value:unknown,length:number)=>typeof value==='string'&&new RegExp('^[a-f0-9]{'+length+'}$').test(value);

type ArchiveReader={read(path:string):Promise<unknown>};
type ArchiveManifest={
 format:string;status:string;digest:string;salt:string;iv:string;tag:string;parts:number;capturedAt:string
};
type EncryptedArchive={payload:string;salt:string;iv:string;tag:string;digest:string};

/** Offline / emulator only. Returns ciphertext for a separate, explicitly
 * authorized decrypt-and-reconcile step. No canonical authority is issued.
 * Two passes detect observable mutations, not global atomicity or ABA changes. */
export async function readStagedOperationalArchive(
 reader:ArchiveReader,digest:string
):Promise<EncryptedArchive>{
 if(!digestPattern.test(digest))throw Error('ARCHIVE_INVALID_DIGEST');
 const root='_migration_operational_archive/'+digest;
 const readPass=async()=>{
  const raw=await reader.read(root);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('ARCHIVE_MANIFEST_MISSING');
  const m=raw as ArchiveManifest;
  if(m.format!=='operational-preliminary-v1'||m.status!=='preliminary_not_canonical'||
     m.digest!==digest||!hex(m.salt,32)||!hex(m.iv,24)||!hex(m.tag,32)||
     !Number.isSafeInteger(m.parts)||m.parts<1||m.parts>180||
     typeof m.capturedAt!=='string'||!Number.isFinite(Date.parse(m.capturedAt)))
   throw Error('ARCHIVE_MANIFEST_INVALID');
  const parts:string[]=[];
  for(let i=0;i<m.parts;i++){
   const value=await reader.read(root+'-p'+i);
   if(!value||typeof value!=='object'||Array.isArray(value))throw Error('ARCHIVE_PART_MISSING');
   const p=value as {index?:unknown;payload?:unknown;checksum?:unknown};
   if(p.index!==i||typeof p.payload!=='string'||p.payload.length<1||
      p.payload.length>300000||!hex(p.checksum,64)||sha256(p.payload)!==p.checksum)
    throw Error('ARCHIVE_PART_INVALID');
   parts.push(p.payload);
  }
  const payload=parts.join('');
  if(payload.length>120000000||sha256(payload)!==digest)throw Error('ARCHIVE_ROOT_MISMATCH');
  return {manifest:m,archive:{payload,salt:m.salt,iv:m.iv,tag:m.tag,digest}};
 };
 const first=await readPass();
 const second=await readPass();
 if(JSON.stringify(first)!==JSON.stringify(second))throw Error('ARCHIVE_CHANGED_DURING_READ');
 return second.archive;
}
