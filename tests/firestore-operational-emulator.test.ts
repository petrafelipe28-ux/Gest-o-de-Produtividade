import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,terminate,doc,setDoc,getDoc,collection,getDocsFromServer} from 'firebase/firestore';
import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {createOperationalTransferService} from '../server/firestoreOperationalTransfer.ts';
import {createOperationalRemovalService} from '../server/firestoreOperationalRemoval.ts';
import {createAuditedOperationalRemovalService} from '../server/firestoreAuditedOperationalRemoval.ts';
import {createAtomicAdministrativeRemoval} from '../server/firestoreAtomicAdministrativeRemoval.ts';
import {caixaAliases} from '../server/caixaLookupIndex.ts';
import {commitFreshLaunchEdits} from '../server/firestoreLaunchEdit.ts';
import {OPERATIONAL_COLLECTIONS} from '../server/firestoreOperationalRepository.ts';
import {readStableOperationalBootstrap} from '../server/firestoreOperationalBootstrapRead.ts';
import {buildPartitionedSnapshot,recoverBoxesSnapshot} from '../server/launchSnapshotRecovery.ts';
import {reconcileBootstrapBoxes} from '../server/firestoreBootstrapBoxes.ts';
import {readStableSupervisorRoster,assertSupervisorDocumentIdentity} from '../server/firestoreSupervisorRoster.ts';
import {readFreshBootstrap} from '../server/firestoreFreshBootstrap.ts';

test('Firestore Emulator: required box snapshot must exist before recovery',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required');return;}
 const [host,port]=address.split(':');
 const app=initializeApp({apiKey:'emulator-only',projectId:'demo-firestore-only'},'required-recovery-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(port));
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  await assert.rejects(repo.loadRequired('caixas_base'),{code:'FIRESTORE_OPERATIONAL_REQUIRED_MISSING'});
  await repo.replace('caixas_base',0,[]);
  assert.deepEqual(await repo.loadRequired('caixas_base'),{revision:1,rows:[]});
 }finally{await terminate(db);await deleteApp(app);}
});

test('Firestore Emulator: transfer CAS, replay and stale revision',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required; never connect to production');return;}
 const [host,portText]=address.split(':');
 const port=Number(portText);
 if(!host||!Number.isSafeInteger(port)||port<=0)throw Error('INVALID_EMULATOR_HOST');
 const app=initializeApp({apiKey:'emulator-only',authDomain:'demo-firestore-only.firebaseapp.com',projectId:'demo-firestore-only'},'transfer-emulator-'+process.pid);
 const db=getFirestore(app);
 connectFirestoreEmulator(db,host,port);
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const service=createOperationalTransferService(repo);
  const start=await repo.load('lancamentos');
  assert.equal(start.revision,0,'isolated emulator project required');
  await repo.replace('lancamentos',0,[{id:'l1',separador_id:'origem',caixa:'CX-101',pedido:'PED-201'},{id:'l2',separador_id:'origem',caixa:'CX-102',pedido:'PED-202'}]);
  const result=await service.transfer({ids:['l1'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1});
  assert.equal(result.revision,2);
  await assert.rejects(service.transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:1}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l1',separador_id:'destino',caixa:'CX-101',pedido:'PED-201'},{id:'l2',separador_id:'origem',caixa:'CX-102',pedido:'PED-202'}]);
  await service.transfer({ids:['l2'],fromOperatorId:'origem',toOperatorId:'destino',expectedRevision:2});
  assert.equal((await repo.load('lancamentos')).revision,3);
  const removal=createOperationalRemovalService(repo);
  await assert.rejects(removal.remove({ids:['l1','l2'],operatorId:'destino',expectedRevision:2}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  const removed=await removal.remove({ids:['l1'],operatorId:'destino',expectedRevision:3});
  assert.equal(removed.revision,4);
  assert.deepEqual(removed.removed,[{id:'l1',separador_id:'destino',caixa:'CX-101',pedido:'PED-201'}]);
  assert.deepEqual((await repo.load('lancamentos')).rows,[{id:'l2',separador_id:'destino',caixa:'CX-102',pedido:'PED-202'}]);
  await assert.rejects(removal.remove({ids:['l2'],operatorId:'origem',expectedRevision:4}),/FIRESTORE_OPERATIONAL_REMOVAL_PRECONDITION_FAILED/);
  assert.equal((await repo.load('lancamentos')).revision,4);
  const audited=createAuditedOperationalRemovalService(repo);
  const input={operationId:'itallo_removal_test_0001',ids:['l2'],operatorId:'destino',expectedRevision:4,expectedAuditRevision:0};
  const first=await audited.remove(input);
  assert.equal(first.replayed,false);
  assert.equal((await repo.load('lancamentos')).revision,5);
  assert.equal((await repo.load('auditorias_retiradas')).revision,1);
  assert.ok(((await repo.load('auditorias_retiradas')).rows[0] as {releasedAliases:Array<{alias:string;ownerId:string}>}).releasedAliases.some(item=>item.alias==='prefix:102'&&item.ownerId==='l2'));
  assert.equal((await audited.remove(input)).replayed,true);
  await assert.rejects(audited.remove({...input,operatorId:'origem'}),/FIRESTORE_OPERATIONAL_REMOVAL_ID_REUSED/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[]);
  assert.equal((await repo.load('auditorias_retiradas')).rows.length,1);
  await assert.rejects(audited.remove({...input,operationId:'itallo_removal_test_0002',expectedRevision:4,expectedAuditRevision:0}),/FIRESTORE_OPERATIONAL_CONFLICT/);
  assert.equal((await repo.load('auditorias_retiradas')).rows.length,1);
  const savedAudit=await repo.load('auditorias_retiradas');
  const corrupted={...(savedAudit.rows[0] as Record<string,unknown>),fingerprint:'0'.repeat(64)};
  await repo.replace('auditorias_retiradas',savedAudit.revision,[corrupted]);
  await assert.rejects(audited.remove(input),/FIRESTORE_OPERATIONAL_CORRUPT_AUDIT/);
  assert.deepEqual((await repo.load('lancamentos')).rows,[]);
  assert.equal((await repo.load('lancamentos')).revision,5);
 }finally{
  await terminate(db);
  await deleteApp(app);
 }
});

test('Firestore Emulator: edicoes simultaneas preservam o vencedor e rejeitam cadastro alterado',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required');return;}
 const [host,port]=address.split(':');
 const app=initializeApp({apiKey:'emulator-only',projectId:'demo-firestore-only'},'edit-race-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(port));
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const [oldLaunches,oldRoster]=await Promise.all([repo.load('lancamentos'),repo.load('separadores')]);
  await repo.replaceBatch([
   {collection:'lancamentos',expectedRevision:oldLaunches.revision,rows:[{id:'edit1',itens:1,separador_id:'op1'}]},
   {collection:'separadores',expectedRevision:oldRoster.revision,rows:[{id:'op1',nome:'A',ativo:true}]}
  ]);
  const [launches,roster]=await Promise.all([repo.load('lancamentos'),repo.load('separadores')]);
  const results=await Promise.allSettled([2,3].map(itens=>commitFreshLaunchEdits(repo,{launches,roster,items:[{id:'edit1',itens,separador_id:'op1'}]})));
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  const rejected=results.find(result=>result.status==='rejected');
  assert.equal(rejected?.status==='rejected'&&rejected.reason.code,'FIRESTORE_OPERATIONAL_CONFLICT');
  const after=await repo.load('lancamentos'),newRoster=await repo.load('separadores');
  assert.ok([2,3].includes((after.rows[0] as {itens:number}).itens));
  await repo.replace('separadores',newRoster.revision,[{id:'op1',nome:'B',ativo:false}]);
  await assert.rejects(commitFreshLaunchEdits(repo,{launches:after,roster:newRoster,items:[{id:'edit1',itens:4,separador_id:'op1'}]}),{code:'FIRESTORE_OPERATIONAL_CONFLICT'});
  assert.deepEqual(await repo.load('lancamentos'),after);
 }finally{await terminate(db);await deleteApp(app);}
});

test('Firestore Emulator: retirada atomica disputa real entre duas transacoes',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required');return;}
 const [host,portText]=address.split(':');
 const app=initializeApp({apiKey:'emulator-only',projectId:'demo-firestore-only'},'admin-race-'+process.pid);
 const db=getFirestore(app);
 connectFirestoreEmulator(db,host,Number(portText));
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const row={id:'race_l1',caixa:'CX-987654',pedido:'PED-123456',separador_id:'op',
   autor:'Importação administrativa (contingência)'};
  const ledger=[...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)])].map(id=>({id,ownerId:row.id}));
  const receipt={id:'receipt_race_123456789',fingerprint:'b'.repeat(64),rows:[row],
   response:{lancamentos:[row],totalInserted:1}};
  const current=await Promise.all(['lancamentos','indices_deduplicacao','confirmacoes_lancamentos','auditorias_retiradas'].map(c=>repo.load(c as any)));
  await repo.replaceBatch([
   {collection:'lancamentos',expectedRevision:current[0].revision,rows:[row]},
   {collection:'indices_deduplicacao',expectedRevision:current[1].revision,rows:ledger},
   {collection:'confirmacoes_lancamentos',expectedRevision:current[2].revision,rows:[receipt]},
   {collection:'auditorias_retiradas',expectedRevision:current[3].revision,rows:[]}
  ]);
  const service=createAtomicAdministrativeRemoval(repo);
  const input={operationId:'admin_emulator_race_001',operatorId:'op',ids:[row.id],expectedRevisions:{
   lancamentos:current[0].revision+1,indices_deduplicacao:current[1].revision+1,
   confirmacoes_lancamentos:current[2].revision+1,auditorias_retiradas:current[3].revision+1}};
  const outcomes=await Promise.allSettled([service.remove(input),service.remove(input)]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outcomes.filter(r=>r.status==='rejected').length,1);
  assert.deepEqual((await repo.load('lancamentos')).rows,[]);
  assert.deepEqual((await repo.load('indices_deduplicacao')).rows,[]);
  const confirmations=await repo.load('confirmacoes_lancamentos');
  assert.equal(((confirmations.rows[0] as any).removedRows||[]).length,1);
  assert.equal((await repo.load('auditorias_retiradas')).rows.length,1);
 }finally{
  await terminate(db);
  await deleteApp(app);
 }
});

test('Firestore Emulator: bootstrap preserves every required operational ledger and rejects changed snapshots',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required; no production access');return;}
 const [host,portText]=address.split(':');
 if(!host||!Number.isSafeInteger(Number(portText))||Number(portText)<=0)throw Error('INVALID_EMULATOR_HOST');
 // A separate emulator project prevents this preservation fixture from touching
 // concurrent test data in demo-firestore-only.
 const projectId='demo-bootstrap-preservation-'+process.pid;
 const app=initializeApp({apiKey:'emulator-only',projectId},'bootstrap-preservation-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(portText));
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const fixtures:Record<string,unknown[]>={
   separadores:[{id:'op-1',nome:'Operador',ativo:true}],
   lancamentos:[{id:'launch-1',caixa:'CX-1',pedido:'P-1',separador_id:'op-1',itens:1,data:'2026-12-29'}],
   caixas_base:[{id:'box-1',caixa:'CX-1',pedido:'P-1',itens:1}],
   reinicios_produtividade:[{id:'reset-1',operadorId:'op-1',data:'2026-12-29'}],
   tempos_operacao:[{id:'time-1',operadorId:'op-1',duracao:90}],
   tempos_ociosos:[{id:'idle-1',operadorId:'op-1',duracao:30}],
   confirmacoes_lancamentos:[{id:'receipt-1',fingerprint:'a'.repeat(64),response:{lancamentos:[{id:'launch-1'}]}}],
   estados_atividade:[{id:'activity-1',operadorId:'op-1',ativo:true}],
   auditorias_retiradas:[{id:'audit-1',operadorId:'op-1',tipo:'historico'}],
   indices_deduplicacao:[{id:'dedup-1',ownerId:'launch-1'}]
  };
  for(const name of OPERATIONAL_COLLECTIONS){
   assert.equal((await repo.load(name)).revision,0);
   await repo.replace(name,0,fixtures[name]);
  }
  const recovered=await readStableOperationalBootstrap(repo);
  assert.equal(recovered.length,OPERATIONAL_COLLECTIONS.length);
  for(const {name,snapshot} of recovered){
   assert.equal(snapshot.revision,1);
   assert.deepEqual(snapshot.rows,fixtures[name]);
  }
  // The second pass must detect a writer changing a stored ledger mid-bootstrap.
  let receiptReads=0;
  await assert.rejects(readStableOperationalBootstrap({loadRequired:async name=>{
   const snapshot=await repo.loadRequired(name);
   if(name==='confirmacoes_lancamentos'&&++receiptReads===2){
    await repo.replace(name,snapshot.revision,[...snapshot.rows,{id:'receipt-2'}]);
    return repo.loadRequired(name);
   }
   return snapshot;
  }}),/FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED/);
  assert.deepEqual((await repo.loadRequired('lancamentos')).rows,fixtures.lancamentos);
  assert.deepEqual((await repo.loadRequired('caixas_base')).rows,fixtures.caixas_base);
 }finally{await terminate(db);await deleteApp(app);}
});

test('Firestore Emulator: canonical box candidate is verified against operational boxes without touching other ledgers',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('FIRESTORE_EMULATOR_HOST required; no production access');return;}
 const [host,portText]=address.split(':');
 const projectId='demo-candidate-reconciliation-'+process.pid;
 const app=initializeApp({apiKey:'emulator-only',projectId},'candidate-reconciliation-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(portText));
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const boxes=[{id:'box-1',caixa:'CX-101',pedido:'PED-101',itens:3}];
  const launch={id:'launch-1',caixa:'CX-101',pedido:'PED-101',itens:3,separador_id:'op-1',data:'2026-12-29'};
  const otherCollections:Record<string,unknown[]>={
   separadores:[{id:'op-1',nome:'Operador',ativo:true}],
   lancamentos:[launch],
   reinicios_produtividade:[{id:'reset-1',operadorId:'op-1'}],
   tempos_operacao:[{id:'time-1',operadorId:'op-1'}],
   tempos_ociosos:[{id:'idle-1',operadorId:'op-1'}],
   confirmacoes_lancamentos:[{id:'receipt-1',fingerprint:'b'.repeat(64),response:{lancamentos:[launch]}}],
   estados_atividade:[{id:'state-1',operadorId:'op-1'}],
   auditorias_retiradas:[{id:'audit-1',operadorId:'op-1'}],
   indices_deduplicacao:[{id:'prefix:101',ownerId:'launch-1'}]
  };
  for(const name of OPERATIONAL_COLLECTIONS){
   await repo.replace(name,0,name==='caixas_base'?boxes:otherCollections[name]);
  }
  const before=await readStableOperationalBootstrap(repo);
  const snapshot=buildPartitionedSnapshot(boxes,'boxes',1,'emulator-verification');
  const base='_canonical_caixas_snapshots';
  await setDoc(doc(db,base,snapshot.manifest.digest),snapshot.manifest);
  for(let i=0;i<snapshot.parts.length;i++)
   await setDoc(doc(db,base,snapshot.manifest.digest+'-p'+i),snapshot.parts[i]);
  const manifestDoc=await getDoc(doc(db,base,snapshot.manifest.digest));
  assert.equal(manifestDoc.exists(),true);
  const candidate=await recoverBoxesSnapshot(manifestDoc.data(),async i=>{
   const part=await getDoc(doc(db,base,snapshot.manifest.digest+'-p'+i));
   if(!part.exists())throw Error('FIRESTORE_BOX_CANDIDATE_PART_MISSING');
   return part.data();
  });
  assert.deepEqual(reconcileBootstrapBoxes(before.find(x=>x.name==='caixas_base')!.snapshot.rows as typeof boxes,candidate),boxes);
  const after=await readStableOperationalBootstrap(repo);
  assert.deepEqual(after,before,'canonical candidate validation must not rewrite operational records');
  await assert.rejects(Promise.resolve().then(()=>reconcileBootstrapBoxes(boxes,[{...boxes[0],itens:999}])),/FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT/);
  assert.deepEqual(await readStableOperationalBootstrap(repo),before);
 }finally{await terminate(db);await deleteApp(app);}
});

test('Firestore Emulator: supervisor roster retains every account and fails on concurrent mutation',async t=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('Firestore Emulator required; no production access');return;}
 const [host,portText]=address.split(':');
 if(host!=='127.0.0.1'||!Number.isSafeInteger(Number(portText))||Number(portText)<=0)
  throw Error('FIRESTORE_EMULATOR_ISOLATION_REQUIRED');
 const projectId='demo-supervisor-reconciliation-'+process.pid;
 const app=initializeApp({apiKey:'emulator-only',projectId},'supervisor-reconciliation-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(portText));
 const admin={id:'sup_bootstrap_'+ 'a'.repeat(64),name:'Admin',email:'admin@example.test',role:'administrador',passwordHash:'hash-a',passwordSalt:'salt-a'};
 const existing={id:'sup-existing',name:'Existing',email:'existing@example.test',role:'supervisor',passwordHash:'hash-b',passwordSalt:'salt-b'};
 try{
  await Promise.all([setDoc(doc(db,'supervisores',admin.id),admin),setDoc(doc(db,'supervisores',existing.id),existing)]);
  const list=async()=>{const snap=await getDocsFromServer(collection(db,'supervisores'));return snap.docs.map(d=>({...d.data(),id:d.id} as typeof admin));};
  const recovered=await readStableSupervisorRoster({list},admin);
  assert.equal(recovered.length,2);
  assert.deepEqual(new Set(recovered.map(s=>s.id)),new Set([admin.id,existing.id]));
  assert.equal(recovered.find(s=>s.id===existing.id)?.passwordHash,existing.passwordHash);
  let pass=0;
  await assert.rejects(readStableSupervisorRoster({list:async()=>{
   const rows=await list();
   if(++pass===1)await setDoc(doc(db,'supervisores',existing.id),{...existing,passwordHash:'mutated'});
   return rows;
  }},admin),/FIRESTORE_SUPERVISOR_ROSTER_CHANGED/);
  const changed=await list();
  assert.equal(changed.find(s=>s.id===existing.id)?.passwordHash,'mutated','read-only reconciliation must not rewrite accounts');
 }finally{await terminate(db);await deleteApp(app);}
});

test('Firestore Emulator: combined bootstrap rehearsal uses persisted boxes, candidate and complete supervisor roster',async t=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('emulator required');return;}
 const [host,portText]=address.split(':');
 if(host!=='127.0.0.1'||!Number.isSafeInteger(Number(portText))||Number(portText)<=0)
  throw Error('FIRESTORE_EMULATOR_ISOLATION_REQUIRED');
 const projectId='demo-combined-bootstrap-'+process.pid;
 const app=initializeApp({apiKey:'emulator-only',projectId},'combined-bootstrap-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(portText));
 const admin={id:'sup_bootstrap_'+'c'.repeat(64),name:'Admin',email:'admin-combined@example.test',role:'administrador',passwordHash:'h1',passwordSalt:'s1'};
 const operator={id:'sup-operator',name:'Supervisor',email:'supervisor-combined@example.test',role:'supervisor',passwordHash:'h2',passwordSalt:'s2'};
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const boxes=[{id:'box-1',caixa:'CX-100',pedido:'P-100',itens:2}];
  const lancamentos=[{id:'launch-1',caixa:'CX-100',pedido:'P-100',itens:2,separador_id:'op-1',data:'2026-12-29'}];
  for(const name of OPERATIONAL_COLLECTIONS){
   await repo.replace(name,0,name==='caixas_base'?boxes:name==='lancamentos'?lancamentos:[]);
  }
  await setDoc(doc(db,'supervisores',admin.id),admin);
  await setDoc(doc(db,'supervisores',operator.id),operator);
  await setDoc(doc(db,'config','firestore_only_bootstrap_v1'),{version:1,supervisorId:admin.id});
  const candidate=buildPartitionedSnapshot(boxes,'boxes',1,'combined-bootstrap');
  const root='_canonical_caixas_snapshots';
  await setDoc(doc(db,root,candidate.manifest.digest),candidate.manifest);
  for(let i=0;i<candidate.parts.length;i++)
   await setDoc(doc(db,root,candidate.manifest.digest+'-p'+i),candidate.parts[i]);
  const boot=await readFreshBootstrap({
   marker:async()=>{const snap=await getDoc(doc(db,'config','firestore_only_bootstrap_v1'));return snap.exists()?snap.data() as any:null},
   supervisor:async id=>{const snap=await getDoc(doc(db,'supervisores',id));return snap.exists()?snap.data() as any:null}
  });
  const supervisors=await readStableSupervisorRoster({list:async()=>{
   const snap=await getDocsFromServer(collection(db,'supervisores'));
   return snap.docs.map(entry=>assertSupervisorDocumentIdentity(entry.id,entry.data()));
  }},boot);
  const recovered=await readStableOperationalBootstrap(repo);
  const manifestDoc=await getDoc(doc(db,root,candidate.manifest.digest));
  assert.ok(manifestDoc.exists());
  const restored=await recoverBoxesSnapshot(manifestDoc.data(),async index=>{
   const part=await getDoc(doc(db,root,candidate.manifest.digest+'-p'+index));
   if(!part.exists())throw Error('FIRESTORE_BOX_CANDIDATE_PART_MISSING');
   return part.data();
  });
  assert.deepEqual(reconcileBootstrapBoxes(recovered.find(x=>x.name==='caixas_base')!.snapshot.rows as typeof boxes,restored),boxes);
  assert.equal(supervisors.length,2);
  assert.equal(supervisors.find(s=>s.id===operator.id)?.passwordHash,operator.passwordHash);
  assert.deepEqual(recovered.find(x=>x.name==='lancamentos')!.snapshot.rows,lancamentos);
  assert.deepEqual(await readStableOperationalBootstrap(repo),recovered,'rehearsal cannot mutate operational state');
  await repo.replace('caixas_base',1,[{...boxes[0],itens:99}]);
  const changed=await readStableOperationalBootstrap(repo);
  assert.throws(()=>reconcileBootstrapBoxes(changed.find(x=>x.name==='caixas_base')!.snapshot.rows as typeof boxes,restored),/FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT/);
 }finally{await terminate(db);await deleteApp(app);}
});


test('Firestore Emulator: confirmed launch and SharePoint event commit atomically; held event never overwritten',async(t)=>{
 const address=process.env.FIRESTORE_EMULATOR_HOST;
 if(!address){t.skip('Firestore emulator required');return;}
 const [host,port]=address.split(':');
 const projectId='demo-outbox-atomic-'+process.pid;
 const app=initializeApp({apiKey:'emulator-only',projectId},'outbox-atomic-'+process.pid);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(port));
 try{
  const repo=createOperationalRepository(createFirestoreOperationalStorage(db));
  const launch={id:'lancamento_atomic_001',pedido:'545123456',caixa:'1667000001',itens:3,separador_id:'sep_a',data:'2026-12-29T10:00:00Z'};
  const event={tipo_evento:'LANCAMENTO_EXPEDICAO',operacao:'UPSERT',pedido:'545123456',caixa:'1667000001',itens:3,chave_evento:'a'.repeat(64)};
  const input={id:'receipt_outbox_0001',fingerprint:'b'.repeat(64),lancamentos:[launch],tempos:[],
   expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0},
   response:{lancamentos:[launch]},outboxEvents:[{pedido:event.pedido,chave_evento:event.chave_evento,event}]};
  const saved=await repo.confirmBatch(input);
  assert.equal(saved.replayed,false);
  const pending=await getDoc(doc(db,'_sharepoint_outbox',event.pedido));
  assert.equal(pending.exists(),true);
  assert.equal(pending.data()?.status,'permanent');
  assert.equal(pending.data()?.lastError,'migration_reconciliation_required');
  assert.deepEqual(pending.data()?.event,event);
  assert.equal((await repo.load('lancamentos')).revision,1);
  assert.equal((await repo.confirmBatch(input)).replayed,true);
  const conflicting={...event,chave_evento:'c'.repeat(64)};
  const next={...launch,id:'lancamento_atomic_002'};
  await assert.rejects(repo.confirmBatch({
   id:'receipt_outbox_0002',fingerprint:'d'.repeat(64),lancamentos:[launch,next],tempos:[],
   expectedRevisions:{lancamentos:1,tempos_operacao:1,confirmacoes_lancamentos:1},
   response:{lancamentos:[next]},
   outboxEvents:[{pedido:event.pedido,chave_evento:conflicting.chave_evento,event:conflicting}]
  }),{code:'FIRESTORE_OUTBOX_EVENT_CONFLICT'});
  assert.equal((await repo.load('lancamentos')).revision,1);
  assert.deepEqual((await getDoc(doc(db,'_sharepoint_outbox',event.pedido))).data()?.event,event);
 }finally{await terminate(db);await deleteApp(app);}
});
