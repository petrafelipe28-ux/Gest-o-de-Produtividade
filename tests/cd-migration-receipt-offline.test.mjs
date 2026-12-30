import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compileReceiptArchive,verifyReceiptArchive} from '../scripts/cd-migration-receipt-offline.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
test('large historical receipt is split deterministically and reconstructed completely',()=>{
 const receipt={fingerprint:'fixture',response:{lancamentos:[{id:'a',text:'á'.repeat(150000)}]},tempos:[],rows:[{id:'a'}],extra:'x'.repeat(300000)};
 const row={collection:'config',id:'confirmacao_lancamento_id',data:{fingerprint:receipt.fingerprint,response:receipt.response,tempos:receipt.tempos,rows:receipt.rows,migrationReceipt:receipt,contingenciaMirrorDigest:'digest'}};
 const one=compileReceiptArchive([row]),two=compileReceiptArchive([row]);assert.equal(one.plan.planId,two.plan.planId);assert(one.summary.parts>1);
 const canonical=one.records.find(x=>x.id===row.id);assert.deepEqual(Object.keys(canonical.data).sort(),['contingenciaMirrorDigest','fingerprint','response','tempos'].sort());
 const pieces=one.records.filter(x=>x.data?.payload).sort((a,b)=>a.data.index-b.data.index);const bytes=Buffer.concat(pieces.map(x=>{const b=Buffer.from(x.data.payload,'base64');assert.equal(sha(b),x.data.checksum);return b;}));
 assert.deepEqual(JSON.parse(bytes.toString('utf8')),receipt);assert(one.plan.batches.every(b=>b.body.writes.every(w=>Buffer.byteLength(JSON.stringify(w))<=750000)));
 assert.equal(verifyReceiptArchive(one.records,[row]).verified,1);
 const missing=one.records.filter(r=>r!==pieces[0]);assert.throws(()=>verifyReceiptArchive(missing,[row]),/receipt_part_invalid/);
 const corrupt=structuredClone(one.records);corrupt.find(r=>r.data?.payload).data.payload='eA==';assert.throws(()=>verifyReceiptArchive(corrupt,[row]),/checksum_mismatch/);
 const badManifest=structuredClone(one.records);badManifest.find(r=>r.data?.partCount).data.originalBytes++;assert.throws(()=>verifyReceiptArchive(badManifest,[row]),/archive_mismatch/);
 assert.throws(()=>compileReceiptArchive([row,{collection:'config',id:'migration_receipt_archive_'+sha(row.id),data:{}}]),/collision/);
});
