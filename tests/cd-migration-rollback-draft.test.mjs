import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileReceiptArchive} from '../scripts/cd-migration-receipt-offline.mjs';
import {draftConditionalRollback} from '../scripts/cd-migration-rollback-draft.mjs';
test('rollback draft includes receipt parts and refuses missing, changed or duplicate proof',()=>{
 const r={fingerprint:'f',response:{lancamentos:[]},tempos:[],rows:[]};
 const c=compileReceiptArchive([{collection:'config',id:'confirmacao_lancamento_x',data:{...r,migrationReceipt:r,contingenciaMirrorDigest:'d'}}]);
 const writes=c.plan.batches.flatMap(b=>b.body.writes.slice(0,-1));
 const proofs=writes.map(w=>({name:w.update.name,fields:w.update.fields,planId:c.plan.planId,updateTime:'2026-12-22T12:00:00Z'}));
 assert.equal(draftConditionalRollback(c.plan,proofs).deletions.length,3);
 assert.throws(()=>draftConditionalRollback(c.plan,proofs.slice(1)),/incomplete/);
 assert.throws(()=>draftConditionalRollback(c.plan,[...proofs,proofs[0]]),/duplicate/);
 const changed=structuredClone(proofs);changed[0].fields={};assert.throws(()=>draftConditionalRollback(c.plan,changed),/conflict/);
});
