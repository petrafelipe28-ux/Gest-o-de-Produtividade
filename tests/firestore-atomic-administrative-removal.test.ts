import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createAtomicAdministrativeRemoval} from '../server/firestoreAtomicAdministrativeRemoval.ts';
import {caixaAliases} from '../server/caixaLookupIndex.ts';

test('retirada administrativa confirma quatro livros no mesmo CAS e preserva historico',async()=>{
 const data=new Map<string,{revision:number;rows:any[]}>();
 const storage={
  async read(name:string){return structuredClone(data.get(name)||{revision:0,rows:[]});},
  async compareAndSwapBatch(changes:any[]){
   if(changes.some(c=>(data.get(c.collection)?.revision||0)!==c.expectedRevision))return false;
   for(const c of changes)data.set(c.collection,structuredClone(c.next));
   return true;
  }
 };
 const repository=createOperationalRepository(storage as never);
 const row={id:'l1',caixa:'CX-123',pedido:'PED-456',separador_id:'op',autor:'Importação administrativa (contingência)'};
 const ledger=[...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)])].map(id=>({id,ownerId:'l1'}));
 const receipt={id:'receipt_1234567890123',fingerprint:'a'.repeat(64),rows:[row],response:{lancamentos:[row],totalInserted:1}};
 await repository.replaceBatch([
  {collection:'lancamentos',expectedRevision:0,rows:[row]},
  {collection:'indices_deduplicacao',expectedRevision:0,rows:ledger},
  {collection:'confirmacoes_lancamentos',expectedRevision:0,rows:[receipt]},
  {collection:'auditorias_retiradas',expectedRevision:0,rows:[]}
 ]);
 const service=createAtomicAdministrativeRemoval(repository);
 const input={operationId:'admin_123456789012345',operatorId:'op',ids:['l1'],expectedRevisions:{
  lancamentos:1,indices_deduplicacao:1,confirmacoes_lancamentos:1,auditorias_retiradas:1}};
 await assert.rejects(service.remove({...input,operatorId:'other'}),/FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED/);
 assert.equal((await repository.load('lancamentos')).revision,1);
 const result=await service.remove(input);
 assert.equal(result.replayed,false);
 assert.equal((await repository.load('lancamentos')).rows.length,0);
 assert.equal((await repository.load('indices_deduplicacao')).rows.length,0);
 const changed=(await repository.load('confirmacoes_lancamentos')).rows[0] as any;
 assert.equal(changed.rows.length,0);
 assert.equal(changed.removedRows[0].id,'l1');
 assert.equal((await repository.load('auditorias_retiradas')).rows.length,1);
 await assert.rejects(service.remove(input),/FIRESTORE_OPERATIONAL_CONFLICT/);
 const current=await repository.load('confirmacoes_lancamentos');
 const corrupted=structuredClone(current.rows) as any[];
 corrupted[0].response.lancamentos=[row];
 const liveAgain=await repository.load('lancamentos');
 const indexAgain=await repository.load('indices_deduplicacao');
 await repository.replaceBatch([
  {collection:'confirmacoes_lancamentos',expectedRevision:current.revision,rows:corrupted},
  {collection:'lancamentos',expectedRevision:liveAgain.revision,rows:[row]},
  {collection:'indices_deduplicacao',expectedRevision:indexAgain.revision,rows:ledger}
 ]);
 await assert.rejects(service.remove({...input,operationId:'admin_987654321012345',
  expectedRevisions:{...input.expectedRevisions,lancamentos:3,indices_deduplicacao:3,confirmacoes_lancamentos:3,auditorias_retiradas:2}}),
  /FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS/);

});
