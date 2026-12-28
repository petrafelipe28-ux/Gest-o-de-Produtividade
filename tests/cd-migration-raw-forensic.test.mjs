import {test} from 'node:test';
import assert from 'node:assert/strict';
import {migrationFixture} from '../scripts/cd-migration-self-test.mjs';
import {reconcile,requireImportable} from '../scripts/cd-migration-reconcile.mjs';

test('raw forensic reconciliation never invents scan controls or authorizes import',()=>{
 const {snapshot}=migrationFixture();
 snapshot.format='raw-forensic-v1';
 snapshot.hashes['upstash:lancamentos:contingencia:v1']={entries:[],evidence:'captured_unverified',capturedRevision:'1'};
 const result=reconcile(snapshot);assert.equal(result.summary.forensic,true);assert.equal(result.summary.authorityReady,false);
 assert.throws(()=>requireImportable(result),/forensic_snapshot_not_importable/);
 assert(!Object.hasOwn(snapshot.hashes['upstash:lancamentos:contingencia:v1'],'pre'));
});
