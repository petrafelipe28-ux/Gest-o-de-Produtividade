import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createProtectedAdministrativeRemoval} from '../server/firestoreProtectedAdministrativeRemoval.ts';

test('executa relatorio completo read-only sobre quatro snapshots controlados',async()=>{
 const names=['lancamentos','indices_deduplicacao','confirmacoes_lancamentos','auditorias_retiradas'];
 const reads:string[]=[];
 let writes=0;
 const repository=createOperationalRepository({
  async read(collection:string){reads.push(collection);return {revision:5,rows:[]};},
  async compareAndSwap(){writes++;throw Error('UNEXPECTED_WRITE');},
  async compareAndSwapBatch(){writes++;throw Error('UNEXPECTED_WRITE');}
 } as never);
 const report=await createProtectedAdministrativeRemoval(repository).readinessReport();
 assert.deepEqual(reads,names);
 assert.deepEqual(report.counts,Object.fromEntries(names.map(name=>[name,0])));
 assert.deepEqual(report.revisions,Object.fromEntries(names.map(name=>[name,5])));
 assert.equal(report.receiptCompatible,true);
 assert.equal(report.indexCompatible,true);
 assert.equal(report.auditCompatible,true);
 assert.equal(report.readyForRemoval,false);
 assert.equal(writes,0);
});
