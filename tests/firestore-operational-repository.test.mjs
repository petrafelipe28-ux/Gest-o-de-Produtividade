import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository,validateOperationalSnapshot,OPERATIONAL_COLLECTIONS} from '../server/firestoreOperationalRepository.ts';
function fake(){const data=new Map();return {data,storage:{read:async k=>data.get(k)??null,compareAndSwap:async(k,expected,next)=>{if((data.get(k)?.revision??0)!==expected)return false;data.set(k,structuredClone(next));return true;}}};}
test('all operational collections have unique explicit storage keys',()=>{assert.equal(new Set(OPERATIONAL_COLLECTIONS).size,OPERATIONAL_COLLECTIONS.length);assert(OPERATIONAL_COLLECTIONS.includes('auditorias_retiradas'));assert(OPERATIONAL_COLLECTIONS.includes('indices_deduplicacao'));});
test('fresh collection is empty with revision zero',async()=>{const {storage}=fake();assert.deepEqual(await createOperationalRepository(storage).load('separadores'),{revision:0,rows:[]});});
test('durable read after creating a new repository',async()=>{const {storage}=fake();await createOperationalRepository(storage).replace('separadores',0,[{id:'a'}]);assert.deepEqual(await createOperationalRepository(storage).load('separadores'),{revision:1,rows:[{id:'a'}]});});
test('stale writer fails rather than overwriting',async()=>{const {storage}=fake();const r=createOperationalRepository(storage);await r.replace('lancamentos',0,[{id:'1'}]);await assert.rejects(r.replace('lancamentos',0,[{id:'2'}]),/FIRESTORE_OPERATIONAL_CONFLICT/);assert.deepEqual((await r.load('lancamentos')).rows,[{id:'1'}]);});
test('malformed snapshots fail closed',()=>{for(const x of [[],{}, {revision:-1,rows:[]},{revision:0,rows:[null]},{revision:0,rows:'x'}])assert.throws(()=>validateOperationalSnapshot(x),/CORRUPT/);});
test('invalid write does not call adapter',async()=>{const {storage}=fake();const r=createOperationalRepository(storage);await assert.rejects(r.replace('separadores',-1,[]),/INVALID_WRITE/);await assert.rejects(r.replace('separadores',0,[null]),/CORRUPT/);});

test('oversized document is rejected before storage write',async()=>{
 const {storage,data}=fake();const r=createOperationalRepository(storage);
 await assert.rejects(r.replace('lancamentos',0,[{id:'big',payload:'ç'.repeat(400_000)}]),/DOCUMENT_TOO_LARGE/);
 assert.equal(data.size,0);
});
test('unknown collection cannot create an arbitrary Firestore path',async()=>{
 const {storage,data}=fake();const r=createOperationalRepository(storage);
 await assert.rejects(r.replace('../other',0,[{id:'a'}]),/INVALID_COLLECTION/);
 await assert.rejects(r.load('../other'),/INVALID_COLLECTION/);
 assert.equal(data.size,0);
});
test('nonserializable and circular values are rejected before writes',async()=>{
 const {storage,data}=fake();const r=createOperationalRepository(storage);
 const circular={id:'a'};circular.self=circular;
 await assert.rejects(r.replace('separadores',0,[circular]),/INVALID_WRITE/);
 assert.equal(data.size,0);
});

test('batch commit persists launches and operation times atomically',async()=>{
 const data=new Map();
 const storage={read:async k=>data.get(k)??null,compareAndSwap:async()=>{throw Error('unexpected single write')},
  compareAndSwapBatch:async changes=>{
   if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
   for(const c of changes)data.set(c.collection,structuredClone(c.next));return true;
  }};
 const repo=createOperationalRepository(storage);
 await repo.replaceBatch([{collection:'lancamentos',expectedRevision:0,rows:[{id:'l1'}]},{collection:'tempos_operacao',expectedRevision:0,rows:[{id:'t1'}]}]);
 assert.equal((await repo.load('lancamentos')).rows[0].id,'l1');
 assert.equal((await repo.load('tempos_operacao')).rows[0].id,'t1');
 await assert.rejects(repo.replaceBatch([{collection:'lancamentos',expectedRevision:0,rows:[{id:'l2'}]},{collection:'tempos_operacao',expectedRevision:1,rows:[{id:'t2'}]}]),/CONFLICT/);
 assert.equal((await repo.load('tempos_operacao')).rows[0].id,'t1');
});
test('batch rejects duplicate collections and invalid rows before touching storage',async()=>{
 let writes=0;const storage={read:async()=>null,compareAndSwap:async()=>false,compareAndSwapBatch:async()=>{writes++;return true}};
 const repo=createOperationalRepository(storage);
 await assert.rejects(repo.replaceBatch([{collection:'lancamentos',expectedRevision:0,rows:[]},{collection:'lancamentos',expectedRevision:0,rows:[]}]),/INVALID_WRITE/);
 await assert.rejects(repo.replaceBatch([{collection:'lancamentos',expectedRevision:0,rows:[]},{collection:'tempos_operacao',expectedRevision:0,rows:[null]}]),/CORRUPT/);
 assert.equal(writes,0);
});

test('confirmation receipts commit with both snapshots and replay without a second write',async()=>{
 const data=new Map();let writes=0;
 const storage={read:async key=>data.get(key)??null,compareAndSwap:async()=>false,compareAndSwapBatch:async changes=>{
  if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
  writes++;for(const c of changes)data.set(c.collection,structuredClone(c.next));return true;
 }};
 const repo=createOperationalRepository(storage);
 const input={id:'confirmation_00001',fingerprint:'a'.repeat(64),lancamentos:[{id:'l1'}],tempos:[{id:'t1'}],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0},response:{totalInserted:1,lancamentos:[{id:'l1'}]}};
 assert.equal((await repo.confirmBatch(input)).replayed,false);
 assert.equal((await repo.confirmBatch(input)).replayed,true);
 assert.equal(writes,1);
 assert.equal((await repo.load('confirmacoes_lancamentos')).rows.length,1);
 await assert.rejects(repo.confirmBatch({...input,fingerprint:'b'.repeat(64)}),/ID_REUSED/);
 assert.equal(writes,1);
});


test('corrupted or duplicate confirmation receipts fail closed without writes',async()=>{
 const id='confirmation_00001',fingerprint='a'.repeat(64);
 const input={id,fingerprint,lancamentos:[],tempos:[],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:1},response:{ok:true}};
 let writes=0;let receipts=[];
 const storage={read:async name=>name==='confirmacoes_lancamentos'?{revision:1,rows:receipts}:null,compareAndSwap:async()=>false,compareAndSwapBatch:async()=>{writes++;return true}};
 const repo=createOperationalRepository(storage);
 for(const rows of [[{id,fingerprint,response:{ok:true}},{id,fingerprint,response:{ok:true}}],[{id,fingerprint:'bad',response:{ok:true}}],[{id,fingerprint}]]){
  receipts=rows;await assert.rejects(repo.confirmBatch(input),/CORRUPT_RECEIPTS/);
 }
 assert.equal(writes,0);
});

test('reset primitive commits times and audit marker atomically, rejecting stale revisions',async()=>{
 const data=new Map();
 const storage={read:async k=>data.get(k)??null,compareAndSwap:async()=>{throw Error('single write forbidden')},
  compareAndSwapBatch:async changes=>{
   if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
   for(const c of changes)data.set(c.collection,structuredClone(c.next));return true;
  }};
 const repo=createOperationalRepository(storage);
 await repo.replaceBatch([{collection:'tempos_operacao',expectedRevision:0,rows:[{id:'t1'},{id:'t2'}]},
  {collection:'reinicios_produtividade',expectedRevision:0,rows:[]},
  {collection:'separadores',expectedRevision:0,rows:[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}]},
  {collection:'estados_atividade',expectedRevision:0,rows:[{operadorId:'op1',status:'encerrado',encerradoEm:'2026-12-28',encerradoPor:'admin',ociosidadeAdicionalConsolidadaMinutos:12},{operadorId:'op2',status:'encerrado'}]}]);
 const input={expectedRevisions:{tempos_operacao:1,reinicios_produtividade:1,estados_atividade:1,separadores:1},times:[{id:'t1'},{id:'t2'}],resets:[],separadores:[{id:'op1',nome:'Operador 1',ativo:true},{id:'op2',nome:'Operador 2',ativo:true}],states:[{operadorId:'op1',status:'encerrado',encerradoEm:'2026-12-28',encerradoPor:'admin',ociosidadeAdicionalConsolidadaMinutos:12},{operadorId:'op2',status:'encerrado'}],resetRecord:{id:'r1',tipoEscopo:'individual',colaboradorId:'op1',colaboradoresAfetados:[{id:'op1',nome:'Operador 1'}]},removedTimeIds:['t1'],affectedOperatorIds:['op1'],updatedAt:'2026-12-28T10:00:00.000Z'};
 await assert.rejects(repo.prepareResetAndCommit({...input,removedTimeIds:['missing']}),/INVALID_RESET/);
 assert.equal((await repo.load('tempos_operacao')).rows.length,2);
 await repo.prepareResetAndCommit(input);
 assert.deepEqual((await repo.load('tempos_operacao')).rows,[{id:'t2'}]);
 assert.deepEqual((await repo.load('reinicios_produtividade')).rows,[input.resetRecord]);
 assert.equal((await repo.load('estados_atividade')).rows[0].status,'ativo');
 assert.equal((await repo.load('estados_atividade')).rows[1].status,'encerrado');
 await assert.rejects(repo.prepareResetAndCommit({...input,resetRecord:{id:'r2'}}),/CONFLICT/);
 assert.equal((await repo.load('reinicios_produtividade')).rows.length,1);
});

test('two server instances racing same confirmation return one durable write and one replay',async()=>{
 const data=new Map();let writes=0;let arrived=0;let release;
 const gate=new Promise(resolve=>release=resolve);
 const storage={read:async key=>data.get(key)??null,compareAndSwap:async()=>false,compareAndSwapBatch:async changes=>{
  arrived++;if(arrived===2)release();await gate;
  if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
  writes++;for(const c of changes)data.set(c.collection,structuredClone(c.next));return true;
 }};
 const input={id:'confirmation_race_0001',fingerprint:'a'.repeat(64),lancamentos:[{id:'l1'}],tempos:[{id:'t1'}],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0},response:{total:1,lancamentos:[{id:'l1'}]}};
 const results=await Promise.all([createOperationalRepository(storage).confirmBatch(input),createOperationalRepository(storage).confirmBatch(input)]);
 assert.equal(writes,1);assert.deepEqual(results.map(x=>x.replayed).sort(),[false,true]);
 assert.equal(data.get('lancamentos').rows.length,1);
});

test('two server instances with different IDs cannot silently overwrite one another',async()=>{
 const data=new Map();let arrived=0;let release;const gate=new Promise(resolve=>release=resolve);
 const storage={read:async key=>data.get(key)??null,compareAndSwap:async()=>false,compareAndSwapBatch:async changes=>{
  if(++arrived===2)release();await gate;
  if(changes.some(c=>(data.get(c.collection)?.revision??0)!==c.expectedRevision))return false;
  for(const c of changes)data.set(c.collection,structuredClone(c.next));return true;
 }};
 const base={fingerprint:'a'.repeat(64),lancamentos:[{id:'l1'}],tempos:[],expectedRevisions:{lancamentos:0,tempos_operacao:0,confirmacoes_lancamentos:0},response:{ok:true,lancamentos:[{id:'l1'}]}};
 const results=await Promise.allSettled([createOperationalRepository(storage).confirmBatch({...base,id:'confirmation_race_0001'}),createOperationalRepository(storage).confirmBatch({...base,id:'confirmation_race_0002'})]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.match(String(results.find(x=>x.status==='rejected').reason),/CONFLICT/);
 assert.equal(data.get('confirmacoes_lancamentos').rows.length,1);
});
