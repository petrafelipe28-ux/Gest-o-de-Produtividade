// Offline-only transformation. No source stability or import authorization implied.
import {createHash} from 'node:crypto';
import {stable} from './cd-migration-reconcile.mjs';
import {plan} from './cd-migration-batch-plan.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const prefix='migration_receipt_archive_';
export function verifyReceiptArchive(records,originalRecords){
 const lookup=new Map();for(const r of records){const key=r.collection+'/'+r.id;if(lookup.has(key))throw Error('receipt_archive_duplicate');lookup.set(key,r.data);}
 let verified=0;const expectedKeys=new Set();
 for(const original of originalRecords){
  if(original.collection!=='config'||!original.id.startsWith('confirmacao_lancamento_')||!original.data?.migrationReceipt)continue;
  const identity=sha(original.id),manifest=lookup.get('config/'+prefix+identity),canonical=lookup.get('config/'+original.id);
  expectedKeys.add('config/'+prefix+identity);
  if(!manifest||manifest.version!==1||manifest.receiptKeyDigest!==identity||manifest.encoding!=='canonical-json-utf8-base64'||!Number.isSafeInteger(manifest.partCount)||manifest.partCount<1||manifest.partCount>1000||!Number.isSafeInteger(manifest.originalBytes)||manifest.originalBytes<1)throw Error('receipt_manifest_invalid');
  if(!canonical||stable(canonical)!==stable({fingerprint:original.data.fingerprint,response:original.data.response,tempos:original.data.tempos,contingenciaMirrorDigest:original.data.contingenciaMirrorDigest}))throw Error('receipt_canonical_conflict');
  const chunks=[];for(let i=0;i<manifest.partCount;i++){
   expectedKeys.add('config/'+prefix+identity+'_'+i);
   const p=lookup.get('config/'+prefix+identity+'_'+i);
   if(!p||p.version!==1||p.index!==i||p.receiptKeyDigest!==identity||typeof p.payload!=='string'||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(p.payload))throw Error('receipt_part_invalid');
   const b=Buffer.from(p.payload,'base64');if(sha(b)!==p.checksum)throw Error('receipt_part_checksum_mismatch');chunks.push(b);
  }
  const payload=Buffer.concat(chunks);if(payload.length!==manifest.originalBytes||sha(payload)!==manifest.checksum||payload.toString('utf8')!==stable(original.data.migrationReceipt))throw Error('receipt_archive_mismatch');
  verified++;
 }
 for(const key of lookup.keys())if(key.startsWith('config/'+prefix)&&!expectedKeys.has(key))throw Error('receipt_archive_unexpected_document');
 return {verified};
}
export function compileReceiptArchive(records){
 const output=[],keys=new Set(records.map(r=>r.collection+'/'+r.id));let receipts=0,parts=0;
 const add=r=>{const k=r.collection+'/'+r.id;if(keys.has(k))throw Error('receipt_archive_destination_collision');keys.add(k);output.push(r);};
 for(const record of records){
  if(record.collection!=='config'||!record.id.startsWith('confirmacao_lancamento_')||!record.data?.migrationReceipt){output.push(record);continue;}
  const data=record.data,original=data.migrationReceipt;
  if(typeof data.fingerprint!=='string'||!data.response||!Array.isArray(data.tempos)||!Array.isArray(data.rows)||stable(data.rows)!==stable(original.rows)||data.fingerprint!==original.fingerprint||stable(data.response)!==stable(original.response)||stable(data.tempos)!==stable(original.tempos))throw Error('receipt_archive_canonical_mismatch');
  const payload=Buffer.from(stable(original),'utf8'),hash=sha(payload),identity=sha(record.id),chunks=[];
  for(let offset=0;offset<payload.length;offset+=210000)chunks.push(payload.subarray(offset,offset+210000));
  if(!chunks.length)throw Error('receipt_archive_empty');
  const canonical={fingerprint:data.fingerprint,response:data.response,tempos:data.tempos,contingenciaMirrorDigest:data.contingenciaMirrorDigest};
  output.push({...record,data:canonical});
  chunks.forEach((chunk,index)=>{add({collection:'config',id:prefix+identity+'_'+index,data:{version:1,receiptKeyDigest:identity,index,checksum:sha(chunk),payload:chunk.toString('base64')}});parts++;});
  add({collection:'config',id:prefix+identity,data:{version:1,receiptKeyDigest:identity,checksum:hash,originalBytes:payload.length,partCount:chunks.length,encoding:'canonical-json-utf8-base64'}});
  const restored=Buffer.concat(chunks);if(restored.length!==payload.length||sha(restored)!==hash||stable(JSON.parse(restored.toString('utf8')))!==stable(original))throw Error('receipt_archive_reconstruction_failed');
  receipts++;
 }
 verifyReceiptArchive(output,records);
 const result=plan(output);
 return {records:output,plan:result,summary:{receipts,parts,documents:result.documents,writes:result.totalWrites,batches:result.batches.length,days:result.days.length,planId:result.planId,status:'offline_draft_not_authorized'}};
}
