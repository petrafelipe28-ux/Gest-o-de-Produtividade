import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createAtomicAdministrativeRemoval} from '../server/firestoreAtomicAdministrativeRemoval.ts';
import {caixaAliases} from '../server/caixaLookupIndex.ts';

test('duas retiradas concorrentes nao aplicam gravacao parcial nem duplicam auditoria',async()=>{
 const data=new Map<string,{revision:number;rows:any[]}>();
 let entered=0;
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 let race=false;
 const storage={
  async read(name:string){return structuredClone(data.get(name)||{revision:0,rows:[]});},
  async compareAndSwapBatch(changes:any[]){
   if(race){
    entered++;
    if(entered===2)release();
    await gate;
   }
   if(changes.some(c=>(data.get(c.collection)?.revision||0)!==c.expectedRevision))return false;
   for(const c of changes)data.set(c.collection,structuredClone(c.next));
   return true;
  }
 };
 const repository=createOperationalRepository(storage as never);
 const row={id:'l1',caixa:'CX-123',pedido:'PED-456',separador_id:'op',autor:'Importação administrativa (contingência)'};
 const ledger=[...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)])].map(id=>({id,ownerId:row.id}));
 const receipt={id:'receipt_1234567890123',fingerprint:'a'.repeat(64),rows:[row],response:{lancamentos:[row],totalInserted:1}};
 await repository.replaceBatch([
  {collection:'lancamentos',expectedRevision:0,rows:[row]},
  {collection:'indices_deduplicacao',expectedRevision:0,rows:ledger},
  {collection:'confirmacoes_lancamentos',expectedRevision:0,rows:[receipt]},
  {collection:'auditorias_retiradas',expectedRevision:0,rows:[]}
 ]);
 race=true;
 const service=createAtomicAdministrativeRemoval(repository);
 const input={operationId:'admin_123456789012345',operatorId:'op',ids:['l1'],expectedRevisions:{
  lancamentos:1,indices_deduplicacao:1,confirmacoes_lancamentos:1,auditorias_retiradas:1}};
 const outcomes=await Promise.allSettled([service.remove(input),service.remove(input)]);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
 assert.match(String((outcomes.find(x=>x.status==='rejected') as PromiseRejectedResult).reason),/FIRESTORE_OPERATIONAL_CONFLICT/);
 for(const collection of ['lancamentos','indices_deduplicacao','confirmacoes_lancamentos','auditorias_retiradas'] as const)
  assert.equal((await repository.load(collection)).revision,2);
 assert.equal((await repository.load('auditorias_retiradas')).rows.length,1);
 assert.equal((await repository.load('lancamentos')).rows.length,0);
 assert.equal((await repository.load('indices_deduplicacao')).rows.length,0);
 assert.equal(((await repository.load('confirmacoes_lancamentos')).rows[0] as any).removedRows.length,1);
});
