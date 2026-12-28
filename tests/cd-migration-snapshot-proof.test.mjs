import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotProof,verifySnapshotProof} from '../scripts/cd-migration-snapshot-proof.mjs';

test('new snapshot binds original overlay receipt count, source revisions and all captured content',()=>{
 const snapshot={version:1,strings:{essential:'original'},partitions:{},hashes:{'base:caixas:v2':{__revision:'base1',__count:'1','box:id':'{}'},'base:caixas:redis_primary:v1':{__revision:'overlay1',__count:'1',__source_revision:'base1',__receipts:'1','box:code':'{}','receipt:id':'{}'},'upstash:lancamentos:contingencia:v1':{__revision:'journal1'}}};
 snapshot.integrity=createSnapshotProof(snapshot);assert.equal(snapshot.integrity.source.overlayReceipts,1);assert(verifySnapshotProof(snapshot));
 const changed=structuredClone(snapshot);changed.strings.essential='changed';assert.throws(()=>verifySnapshotProof(changed),/snapshot_proof_invalid/);
 const bad=structuredClone(snapshot);bad.hashes['base:caixas:redis_primary:v1'].__receipts='0';assert.throws(()=>createSnapshotProof(bad),/count_mismatch/);
 const revision=structuredClone(snapshot);revision.hashes['base:caixas:redis_primary:v1'].__source_revision='different';assert.throws(()=>createSnapshotProof(revision),/revision_unverified/);
});
