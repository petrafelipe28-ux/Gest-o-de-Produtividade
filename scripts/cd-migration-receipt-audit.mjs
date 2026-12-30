// Offline forensic plan only. Never connects or authorizes import.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {decryptRawSnapshot} from './cd-migration-raw-envelope.mjs';
import {verifySnapshotProof} from './cd-migration-snapshot-proof.mjs';
import {reconcile} from './cd-migration-reconcile.mjs';
import {compileReceiptArchive} from './cd-migration-receipt-offline.mjs';
try{
 const path=process.env.CD_MIGRATION_ARCHIVE_OUTPUT,password=process.env.CD_MIGRATION_ARCHIVE_PASSWORD,expected='b2e9ea15f579073165cac5b89d9f1d38b1cc7c70e3acc645e1b49371a8dff723';
 if(!path||!password)throw Error('archive_configuration_missing');
 const raw=readFileSync(path);if(createHash('sha256').update(raw).digest('hex')!==expected)throw Error('archive_file_checksum_mismatch');
 const snapshot=decryptRawSnapshot(JSON.parse(raw.toString('utf8')),password);verifySnapshotProof(snapshot);
 const forensic={format:'raw-forensic-v1',summary:{missing:snapshot.missing||[]},strings:snapshot.strings,partitions:snapshot.partitions,hashes:{}};
 for(const [key,hash] of Object.entries(snapshot.hashes||{}))forensic.hashes[key]={entries:Object.entries(hash),evidence:'captured_unverified',capturedRevision:hash.__revision??null};
 const result=reconcile(forensic),compiled=compileReceiptArchive(result.records);
 console.log(JSON.stringify({status:'forensic_not_importable',reconciliation:result.summary,receiptArchive:compiled.summary,sourceGloballyConsistent:false,productionWrites:0}));
}catch(error){const message=String(error?.message||'');console.error(/^[a-z_]+(?::[a-z_]+:\d+)?$/.test(message)?message:'forensic_audit_failed');process.exitCode=1;}
