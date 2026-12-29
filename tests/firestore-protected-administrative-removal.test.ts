import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository} from '../server/firestoreOperationalRepository.ts';
import {createProtectedAdministrativeRemoval} from '../server/firestoreProtectedAdministrativeRemoval.ts';

test('conexao protegida produz relatorio e bloqueia retirada sem autorizacao ou SharePoint',async()=>{
 const repo=createOperationalRepository({async read(){return null;},
  async compareAndSwap(){throw Error('WRITE_MUST_NOT_RUN');}} as never);
 const service=createProtectedAdministrativeRemoval(repo);
 assert.deepEqual(await service.report(),{compatible:true,revision:0,checked:0,
  duplicateIds:false,unsupportedCount:0,reasons:{}});
 const input={operationId:'admin_123456789012345',operatorId:'op',ids:['l1'],
  expectedRevisions:{lancamentos:0,indices_deduplicacao:0,confirmacoes_lancamentos:0,auditorias_retiradas:0}};
 await assert.rejects(service.remove(input,{stagingAuthorized:false,sharePointReady:true}),
  /FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY/);
 await assert.rejects(service.remove(input,{stagingAuthorized:true,sharePointReady:false}),
  /FIRESTORE_OPERATIONAL_SHAREPOINT_NOT_READY/);
});
