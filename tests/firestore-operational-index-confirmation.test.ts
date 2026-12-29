import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createOperationalIndexConfirmationService} from '../server/firestoreOperationalIndexConfirmation.ts';
import {caixaAliases} from '../server/caixaLookupIndex.ts';

test('indices e confirmacoes: CAS conjunto e falha sem gravacao parcial',async()=>{
 const data=new Map<string,{revision:number;rows:Record<string,unknown>[]}>();
 const storage={
  async load(collection:string){return structuredClone(data.get(collection)||{revision:0,rows:[]});},
  async compareAndSwapBatch(changes:Array<{collection:string;expectedRevision:number;rows:Record<string,unknown>[]}>) {
   if(changes.some(c=>(data.get(c.collection)?.revision||0)!==c.expectedRevision))
    throw Object.assign(Error('FIRESTORE_OPERATIONAL_CONFLICT'),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
   for(const c of changes)data.set(c.collection,{revision:c.expectedRevision+1,rows:structuredClone(c.rows)});
  }
 };
 const repository=createOperationalRepository(storage as never);
 const rows=[{id:'l1',caixa:'CX-123',pedido:'PED-456',separador_id:'op'}];
 const index=[...new Set([...caixaAliases(rows[0].caixa),...caixaAliases(rows[0].pedido)])].map(id=>({id,ownerId:'l1'}));
 const confirmations=[{id:'c1',fingerprint:'abc'}];
 await repository.replaceBatch([
  {collection:'lancamentos',expectedRevision:0,rows},
  {collection:'indices_deduplicacao',expectedRevision:0,rows:index},
  {collection:'confirmacoes_lancamentos',expectedRevision:0,rows:confirmations}
 ]);
 const service=createOperationalIndexConfirmationService(repository);
 await assert.rejects(service.synchronize({expectedLancamentosRevision:1,expectedIndexRevision:1,expectedConfirmationRevision:1,confirmations:[]}),/FIRESTORE_OPERATIONAL_CONFIRMATION_MISMATCH/);
 assert.equal((await repository.load('indices_deduplicacao')).revision,1);
 const result=await service.synchronize({expectedLancamentosRevision:1,expectedIndexRevision:1,expectedConfirmationRevision:1,confirmations});
 assert.equal(result.indexRevision,2);
 assert.equal((await repository.load('lancamentos')).revision,2);
 await assert.rejects(service.synchronize({expectedLancamentosRevision:1,expectedIndexRevision:1,expectedConfirmationRevision:1,confirmations}),/FIRESTORE_OPERATIONAL_CONFLICT/);
});
