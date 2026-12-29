import {createOperationalRepository} from './firestoreOperationalRepository.ts';
import {validateOperationalIndexSnapshot} from './firestoreOperationalIndexIntegrity.ts';

type Repository=ReturnType<typeof createOperationalRepository>;
type Row={id:string;caixa:string;pedido:string};
type IndexRow={id:string;ownerId:string};

/** Atomic, fail-closed index + confirmation preparation; no administrative deletion route. */
export function createOperationalIndexConfirmationService(repository:Repository){
 return {
  async synchronize(input:{
   expectedLancamentosRevision:number;
   expectedIndexRevision:number;
   expectedConfirmationRevision:number;
   confirmations:Array<Record<string,unknown>&{id:string}>;
  }){
   const {expectedLancamentosRevision,expectedIndexRevision,expectedConfirmationRevision,confirmations}=input;
   if([expectedLancamentosRevision,expectedIndexRevision,expectedConfirmationRevision].some(v=>!Number.isSafeInteger(v)||v<0)||
      !Array.isArray(confirmations)||confirmations.some(row=>!row||typeof row.id!=='string'||!row.id)||
      new Set(confirmations.map(row=>row.id)).size!==confirmations.length)
    throw Error('FIRESTORE_OPERATIONAL_INVALID_CONFIRMATIONS');
   const [lancamentos,indices,stored]=await Promise.all([
    repository.load('lancamentos'),repository.load('indices_deduplicacao'),
    repository.load('confirmacoes_lancamentos')
   ]);
   if(lancamentos.revision!==expectedLancamentosRevision||
      indices.revision!==expectedIndexRevision||stored.revision!==expectedConfirmationRevision)
    throw Error('FIRESTORE_OPERATIONAL_CONFLICT');
   const rows=lancamentos.rows as Row[];
   const current=indices.rows as IndexRow[];
   validateOperationalIndexSnapshot(rows,current);
   if(stored.rows.length!==confirmations.length||
      JSON.stringify(stored.rows)!==JSON.stringify(confirmations))
    throw Error('FIRESTORE_OPERATIONAL_CONFIRMATION_MISMATCH');
   // CAS validates both revisions together; never repair corrupted data implicitly.
   await repository.replaceBatch([
    {collection:'lancamentos',expectedRevision:expectedLancamentosRevision,rows},
    {collection:'indices_deduplicacao',expectedRevision:expectedIndexRevision,rows:current},
    {collection:'confirmacoes_lancamentos',expectedRevision:expectedConfirmationRevision,rows:confirmations}
   ]);
   return {indexRevision:expectedIndexRevision+1,confirmationRevision:expectedConfirmationRevision+1};
  }
 };
}
