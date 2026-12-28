import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['server/firestoreMigration.ts'],bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
test('box reconciliation preserves base, legacy and overlay differences without inventing records',()=>{
 const base=[{id:'b1',caixa:'1',pedido:'10',itens:1},{id:'b2',caixa:'2',pedido:'20',itens:2}];
 const legacy=[{id:'b1',caixa:'1',pedido:'10',itens:1},{id:'l1',caixa:'3',pedido:'30',itens:3}];
 const overlay=[{id:'o1',caixa:'4',pedido:'40',itens:4},{id:'b1',caixa:'1',pedido:'10',itens:99}];
 const pending=[{caixa:'5',pedido:'50',itens:5}];
 const plan=api.reconcileAvailableBoxes(base,legacy,overlay,pending);
 assert.equal(plan.accepted.length,3);
 assert.equal(plan.quarantine.length,3);
 assert.deepEqual(plan.summary,{base:2,legacy:2,overlay:2,commonLegacyBase:1,legacyExclusive:1,overlayExclusive:1,pending:1,quarantined:3});
});
test('create-only migration records are deterministic and quarantine remains explicit',()=>{
 const source={backup:'synthetic'};
 const record=api.buildCreateOnlyMigrationRecord('_migration_quarantine','q1',{caixa:'5',status:'quarantined'},api.migrationFingerprint(source));
 assert.equal(record.collection,'_migration_quarantine');
 assert.equal(record.id,'q1');
 assert.equal(record.data.status,'quarantined');
 assert.equal(record.data.migration.sourceFingerprint.length,64);
 assert.equal(api.deterministicMigrationId('box',source).length,36);
});
