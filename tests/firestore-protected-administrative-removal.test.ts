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

test('comprovante legado impede retirada mesmo com autorizacao e SharePoint sinalizados',async()=>{
 let writes=0;
 const legacy={id:'legacy_receipt_123456',fingerprint:'a'.repeat(64),
  response:{lancamentos:[{id:'l1'}]}};
 const repo=createOperationalRepository({
  async read(collection:string){return {revision:1,rows:collection==='confirmacoes_lancamentos'?[legacy]:[]};},
  async compareAndSwap(){writes++;throw Error('UNEXPECTED_WRITE');},
  async compareAndSwapBatch(){writes++;throw Error('UNEXPECTED_WRITE');}
 } as never);
 const service=createProtectedAdministrativeRemoval(repo);
 const report=await service.report();
 assert.equal(report.compatible,false);
 assert.equal(report.unsupportedCount,1);
 assert.deepEqual(report.reasons,{UNSUPPORTED_RECEIPT_SHAPE:1});
 const input={operationId:'admin_123456789012345',operatorId:'op',ids:['l1'],
  expectedRevisions:{lancamentos:1,indices_deduplicacao:1,confirmacoes_lancamentos:1,auditorias_retiradas:1}};
 await assert.rejects(service.remove(input,{stagingAuthorized:true,sharePointReady:true}),
  /FIRESTORE_OPERATIONAL_RECEIPT_PREFLIGHT_FAILED/);
 assert.equal(writes,0);
});

test('inventario dry-run dos quatro livros nao expõe linhas e nao autoriza retirada',async()=>{
 let writes=0;
 const repository=createOperationalRepository({
  async read(collection:string){return {revision:3,rows:collection==='lancamentos'?[{id:'private_row_1'}]:[]};},
  async compareAndSwap(){writes++;throw Error('UNEXPECTED_WRITE');}
 } as never);
 const report=await createProtectedAdministrativeRemoval(repository).readinessReport();
 assert.equal(report.readyForRemoval,false);
 assert.equal(report.auditCompatible,true);
 assert.equal(report.indexCompatible,false);
 assert.equal(report.indexFailureReason,'FIRESTORE_OPERATIONAL_CORRUPT_INDEX');
 assert.equal(report.reason,'PRODUCTION_GUARD_AND_SHAREPOINT_PENDING');
 assert.deepEqual(report.revisions,{lancamentos:3,indices_deduplicacao:3,
  confirmacoes_lancamentos:3,auditorias_retiradas:3});
 assert.deepEqual(report.counts,{lancamentos:1,indices_deduplicacao:0,
  confirmacoes_lancamentos:0,auditorias_retiradas:0});
 assert.equal(JSON.stringify(report).includes('private_row_1'),false);
 assert.equal(writes,0);
});

test('inventario identifica colisao de aliases sem alterar livros',async()=>{
 let writes=0;
 const repository=createOperationalRepository({
  async read(collection:string){
   if(collection==='lancamentos')return {revision:2,rows:[
    {id:'a',caixa:'CX-123',pedido:'PED-1'},
    {id:'b',caixa:'CX-123',pedido:'PED-2'}]};
   return {revision:2,rows:[]};
  },
  async compareAndSwap(){writes++;throw Error('WRITE_NOT_ALLOWED');}
 } as never);
 const report=await createProtectedAdministrativeRemoval(repository).readinessReport();
 assert.equal(report.indexCompatible,false);
 assert.equal(report.indexFailureReason,'FIRESTORE_OPERATIONAL_ALIAS_COLLISION');
 assert.equal(report.readyForRemoval,false);
 assert.equal(writes,0);
});

test('relatorio detecta auditoria historica adulterada sem executar retirada',async()=>{
 let writes=0;
 const repository=createOperationalRepository({
  async read(collection:string){return {revision:4,rows:collection==='auditorias_retiradas'?
   [{id:'removal_1234567890123',operatorId:'op',ids:['l1'],fingerprint:'a'.repeat(64),
    removed:[{id:'l1',separador_id:'op',caixa:'CX-1',pedido:'PED-1'}],releasedAliases:[]}]:[]};},
  async compareAndSwap(){writes++;throw Error('UNEXPECTED_WRITE');}
 } as never);
 const report=await createProtectedAdministrativeRemoval(repository).readinessReport();
 assert.equal(report.auditCompatible,false);
 assert.equal(report.auditFailureReason,'CORRUPT_AUDIT');
 assert.equal(report.readyForRemoval,false);
 assert.equal(writes,0);
});

test('relatorio identifica divergencia entre auditoria e comprovante sem gravar',async()=>{
 let writes=0;
 const row={id:'l1',separador_id:'op',caixa:'CX-1',pedido:'PED-1'};
 const {createHash}=await import('node:crypto');
 const fingerprint=createHash('sha256').update(JSON.stringify(['op',['l1']])).digest('hex');
 const {prepareOperationalAliasRelease}=await import('../server/firestoreOperationalAliasRelease.ts');
 const audit={id:'removal_1234567890123',operatorId:'op',ids:['l1'],fingerprint,
  removed:[row],releasedAliases:prepareOperationalAliasRelease([row],['l1'])};
 const repository=createOperationalRepository({
  async read(collection:string){return {revision:1,rows:collection==='auditorias_retiradas'?[audit]:[]};},
  async compareAndSwap(){writes++;throw Error('UNEXPECTED_WRITE');}
 } as never);
 const report=await createProtectedAdministrativeRemoval(repository).readinessReport();
 assert.equal(report.auditCompatible,true);
 assert.equal(report.provenanceCompatible,false);
 assert.equal(report.provenanceFailureReason,'AUDIT_RECEIPT_PROVENANCE_MISMATCH');
 assert.equal(writes,0);
});
