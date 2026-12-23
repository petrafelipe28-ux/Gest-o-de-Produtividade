import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['server/hybridReadReconciliation.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {reconcileHybridRows}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const boundaryId='a'.repeat(64);
const old={id:'to_legacy_1',separador_id:'sep_1',tipo:'Almoço',status:'finalizado',data:'2026-12-01',hora_inicio:'12:00',hora_fim:'13:00'};
const recent={id:'to_new_1',separador_id:'sep_1',tipo:'Pausa',status:'em_andamento',data:'2026-12-23',hora_inicio:'15:00'};
const merge=(redisHistorical,firestoreRows,tombstones=[])=>reconcileHybridRows({redisHistorical,firestoreRows,tombstones,boundaryId,sourceComplete:true,destinationComplete:true,tombstonesComplete:true});

test('idle time: historical Redis and new Firestore pauses are visible together',()=>{
 const result=merge([old],[recent]);
 assert.deepEqual(result.rows.map(row=>row.id).sort(),[old.id,recent.id].sort());
});
test('idle time: identical records in both sources count only once',()=>{
 const result=merge([old],[old,recent]);
 assert.equal(result.rows.filter(row=>row.id===old.id).length,1);
});
test('idle time: durable tombstone prevents deleted Redis pause from reappearing',()=>{
 const result=merge([old],[recent],[{id:old.id,boundaryId,deletedAt:'2026-12-23T12:00:00.000Z'}]);
 assert.deepEqual(result.rows.map(row=>row.id),[recent.id]);
});
test('idle time: divergent duplicate IDs fail closed rather than silently picking a winner',()=>{
 assert.throws(()=>merge([old],[{...old,hora_fim:'13:30'}]),/HYBRID_READ_/);
});
test('idle time: incomplete tombstones cannot be treated as a safe merged view',()=>{
 assert.throws(()=>reconcileHybridRows({redisHistorical:[old],firestoreRows:[recent],tombstones:[],boundaryId,sourceComplete:true,destinationComplete:true,tombstonesComplete:false}),/HYBRID_READ_/);
});
