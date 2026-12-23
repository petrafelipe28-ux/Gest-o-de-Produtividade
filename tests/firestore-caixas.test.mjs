import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdir, writeFile, rm } from 'node:fs/promises';

// SDK is fully mocked: production-mode configuration still needs a non-secret synthetic backend key.
const priorBackendKey=process.env.FIRESTORE_BACKEND_API_KEY;process.env.FIRESTORE_BACKEND_API_KEY='synthetic-test-backend-key';
after(()=>{if(priorBackendKey===undefined)delete process.env.FIRESTORE_BACKEND_API_KEY;else process.env.FIRESTORE_BACKEND_API_KEY=priorBackendKey;});

const tempDir = new URL('./.firestore-test-build/', import.meta.url);
await mkdir(tempDir, { recursive: true });
after(() => rm(tempDir, { recursive: true, force: true }));
const result = await build({
  entryPoints: ['server/firebase.ts'], bundle: true, platform: 'node', format: 'esm',
  write: false, plugins: [{ name: 'sdk-mock', setup(b) {
    b.onLoad({filter:/server[\\/]firestoreBudget\.ts$/},()=>({loader:'js',contents:"export * from 'firebase/firestore';"}));
    b.onLoad({ filter: /server[\\/]redis\.ts$/ }, () => ({ loader: 'js', contents: `
      export const loadDurableCaixasFromUpstash=()=>globalThis.__cache?.load?.() ?? null;
      export const saveDurableCaixasToUpstash=(...args)=>globalThis.__cache?.save?.(...args) ?? true;
      export const patchDurableCaixasInUpstash=(...args)=>globalThis.__cache?.patch?.(...args) ?? true;
    ` }));
    b.onResolve({ filter: /^firebase\// }, ({ path }) => ({ path, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ loader: 'js', contents:
      path === 'firebase/app'
        ? 'export const getApps=()=>[]; export const initializeApp=()=>({}); export const getApp=()=>({});'
        : path === 'firebase/auth'
        ? 'export const getAuth=()=>{}; export const connectAuthEmulator=()=>{}; export const inMemoryPersistence={}; export const setPersistence=()=>{}; export const signInWithEmailAndPassword=()=>{}; export const signOut=()=>{};'
        : `export const connectFirestoreEmulator=()=>{}; export const getFirestore=()=>({});
           export const collection=(_, name)=>name;
           export const documentId=()=> '__name__';
           export const orderBy=(field,direction)=>({order:field,direction});
           export const limit=(count)=>({count});
           export const startAfter=(cursor)=>({cursor});
           export const query=(name,...constraints)=>({name,constraints});
           export const getDocs=(query)=>globalThis.__readCaixas(query);
           export const getDocsFromServer=getDocs;
           export const doc=(_,name,id)=>({name,id});
           export const getDoc=(ref)=>globalThis.__readDoc?.(ref) ?? { exists:()=>false };
           export const getDocFromServer=getDoc;
           export const setDoc=()=>{};
           export const runTransaction=async (_,callback)=> {
             const operations=[];
             const result=await callback({get:ref=>getDoc(ref),set:(...args)=>operations.push(['set',...args]),delete:(...args)=>operations.push(['delete',...args])});
             if(globalThis.__transactionFails) throw Error('permission-denied');
             globalThis.__operations=operations; return result;
           };
           export const deleteDoc=()=>{}; export const writeBatch=()=>({delete:ref=>globalThis.__deletedRefs.push(ref),set:(ref,value)=>globalThis.__setRefs.push([ref,value]),commit:async()=>{if(globalThis.__deleteFails)throw Error('permission-denied');}});
           export const where=(field,op,value)=>({field,op,value}); export const getCountFromServer=()=>({data:()=>({count:globalThis.__count})});`
    }));
  }}]
});
const compiled = new URL('firebase.mjs', tempDir);
await writeFile(compiled, result.outputFiles[0].text);
const { lerColecaoCompletaCaixasFirestore: carregarTodasCaixasFirestore, carregarTodasCaixasFirestore: loadOptimized, saveDocumentToFirestore, deleteDocumentFromFirestore, batchSaveToFirestore, checkpointCaixasRestauradas, syncFromFirestore, excluirTemposOperacaoFirestore, excluirLancamentosConfirmados } = await import(compiled.href);
const realNow = Date.now;
let clock = realNow();
beforeEach(() => { clock += 24 * 60 * 60_000; Date.now = () => clock; globalThis.__cache={}; globalThis.__readDoc=undefined; globalThis.__count=0; globalThis.__transactionFails=false; globalThis.__operations=[]; });
after(() => { Date.now = realNow; });
const snap = data => ({exists:()=>true, data:()=>data});
const box = (id, pedido=id) => ({id,caixa:id,pedido,itens:7,updatedAt:'2026-10-23T12:00:00.000Z'});
const legacy = (items, extra={}) => ref => {
  if(ref.id==='caixas_base_revision') return snap({revision:'2:token'});
  if(ref.id==='_manifest') return snap({totalItems:items.length,totalParts:1,updatedAt:'2026-10-22T12:00:00.000Z'});
  if(ref.id==='part_0') return snap({items});
  if(ref.id==='deleted_caixas') return snap({ids:[]});
  return {exists:()=>false};
};

test('recuperação percorre todas as páginas e mantém o ID oficial do documento', async () => {
  const docs = Array.from({length: 1001}, (_, i) => ({
    id: `cx_${String(i).padStart(5, '0')}`,
    data: () => ({ id: 'id-antigo', caixa: String(i), pedido: i === 1000 ? '537533658' : String(i), itens: 7 })
  }));
  let calls = 0;
  globalThis.__readCaixas = async q => {
    calls++;
    assert.equal(q.name, 'caixas_base');
    assert.equal(q.constraints.find(c => c.order)?.order, '__name__');
    const count = q.constraints.find(c => c.count).count;
    assert.equal(count, 500);
    const cursor = q.constraints.find(c => c.cursor)?.cursor;
    const start = cursor ? docs.indexOf(cursor) + 1 : 0;
    const page = docs.slice(start, start + count);
    return { docs: page, size: page.length };
  };
  const boxes = await carregarTodasCaixasFirestore();
  assert.equal(calls, 3);
  assert.equal(boxes.length, 1001);
  assert.equal(new Set(boxes.map(b => b.id)).size, 1001);
  assert.equal(boxes.at(-1).pedido, '537533658');
  assert.equal(boxes.at(-1).id, docs.at(-1).id);
});

test('falha do Firestore rejeita a recuperação em vez de retornar coleção vazia', async () => {
  globalThis.__readCaixas = async () => { throw Error('permission-denied'); };
  await assert.rejects(carregarTodasCaixasFirestore(), /permission-denied/);
});

test('coleção realmente vazia retorna vazio', async () => {
  globalThis.__readCaixas = async () => ({ docs: [], size: 0 });
  assert.deepEqual(await carregarTodasCaixasFirestore(), []);
});


test('Upstash válido recupera 18 mil caixas com uma validação e sem consultar a coleção', async () => {
  const items=Array.from({length:18085},(_,i)=>box(String(i)));
  globalThis.__cache.load=()=>({revision:'2:token',items});
  let validationReads=0;
  globalThis.__readDoc=ref=>{assert.equal(ref.id,'caixas_base_revision'); validationReads++; return snap({revision:'2:token'});};
  globalThis.__readCaixas=()=>{throw Error('Não deveria ler caixas_base');};
  assert.equal((await loadOptimized()).length,18085);
  assert.equal(validationReads,1);
});

test('migração usa snapshot compacto e somente alterações; nenhuma paginação completa', async () => {
  const old=box('OLD'); const added=box('NEW','537533658');
  globalThis.__readDoc=legacy([old]); globalThis.__count=2;
  globalThis.__readCaixas=async q=>{
    assert.equal(q.constraints.find(c=>c.field)?.op, '>=');
    assert.equal(q.constraints.find(c=>c.count)?.count,501);
    return {docs:[{id:added.id,data:()=>added}],size:1};
  };
  let saved;
  globalThis.__cache.save=data=>{saved=data;return true;};
  assert.equal((await loadOptimized()).length,2);
  assert.equal(saved.revision,'2:token');
  assert.equal(saved.items.find(x=>x.pedido==='537533658').itens,7);
});

test('snapshot ausente não dispara 18 mil leituras nem publica base incompleta', async () => {
  globalThis.__readCaixas=()=>{throw Error('Varredura proibida');};
  await assert.rejects(loadOptimized(),/cópia compacta válida/);
});

test('migração bloqueia mais de 500 mudanças e divergência do total', async () => {
  globalThis.__readDoc=legacy([box('OLD')]);
  globalThis.__readCaixas=async()=>({docs:[],size:501});
  await assert.rejects(loadOptimized(),/mais de 500/);
  globalThis.__readCaixas=async()=>{ throw Error('Nova leitura bloqueada deveria usar erro anterior'); };
  await assert.rejects(loadOptimized(),/mais de 500/);
  clock += 3600001;
  globalThis.__readCaixas=async()=>({docs:[],size:0}); globalThis.__count=99;
  await assert.rejects(loadOptimized(),/não confere/);
});

test('gravação e exclusão atualizam a versão na mesma transação antes do patch Upstash', async () => {
  globalThis.__readDoc=()=>snap({revision:'3:before'});
  let patches=[]; globalThis.__cache.patch=(...args)=>{patches.push(args);return true;};
  await saveDocumentToFirestore('caixas_base','NEW',box('NEW'));
  assert.equal(globalThis.__operations.length,3);
  assert.equal(globalThis.__operations[0][1].name,'caixas_base');
  assert.equal(globalThis.__operations[1][1].id,'caixas_base_revision');
  assert.equal(patches[0][0],'3:before');
  assert.equal(patches[0][1],globalThis.__operations[1][2].revision);
  await deleteDocumentFromFirestore('caixas_base','NEW');
  assert.equal(globalThis.__operations[0][0],'delete');
  assert.deepEqual(patches[1][3],['NEW']);
  globalThis.__transactionFails=true;
  await assert.rejects(saveDocumentToFirestore('caixas_base','NEW',box('NEW')),/permission-denied/);
  assert.equal(patches.length,2);
});

test('importação atualiza versão por lote sem uma leitura por caixa', async () => {
  let reads=0; globalThis.__readDoc=()=>{reads++;return snap({revision:'3:before'});};
  let patches=0; globalThis.__cache.patch=()=>{patches++;return true;};
  assert.equal(await batchSaveToFirestore('caixas_base',Array.from({length:450},(_,i)=>box(String(i)))),450);
  assert.equal(reads,2); assert.equal(patches,2);
});


test('falha anterior no Upstash é reparada só com os lotes faltantes, incluindo exclusões', async () => {
  globalThis.__cache.load=()=>({revision:'1:first',items:[box('OLD'),box('KEEP')]});
  globalThis.__readDoc=ref=>{assert.equal(ref.id,'caixas_base_revision');return snap({revision:'3:third'});};
  globalThis.__readCaixas=async q=>{
    assert.equal(q.name,'caixas_base_changes');
    return {docs:[
      {data:()=>({sequence:2,revision:'2:second',items:[box('NEW','537533658')],deletedIds:[]})},
      {data:()=>({sequence:3,revision:'3:third',items:[],deletedIds:['OLD']})}
    ],size:2};
  };
  let saved; globalThis.__cache.save=data=>{saved=data;return true;};
  const result=await loadOptimized();
  assert.deepEqual(result.map(item=>item.id).sort(),['KEEP','NEW']);
  assert.equal(saved.revision,'3:third');
});

test('lacuna no diário não é interpretada como recuperação concluída', async () => {
  globalThis.__cache.load=()=>({revision:'1:first',items:[box('OLD')]});
  globalThis.__readDoc=()=>snap({revision:'3:third'});
  globalThis.__readCaixas=async()=>({docs:[{data:()=>({sequence:3,revision:'3:third',items:[],deletedIds:[]})}],size:1});
  await assert.rejects(loadOptimized(),/Histórico de alterações incompleto/);
});


test('backup completo confirmado cria a base durável sem ler os documentos individuais', async () => {
  globalThis.__readDoc=()=>snap({revision:'3:backup'});
  globalThis.__readCaixas=()=>{throw Error('Não deve varrer caixas_base');};
  globalThis.__count=2;
  let published;globalThis.__cache.save=snapshot=>{published=snapshot;return true;};
  assert.equal(await checkpointCaixasRestauradas([box('A'),box('B')]),true);
  assert.equal(published.revision,'3:backup');assert.equal(published.items.length,2);
  published=undefined;globalThis.__count=3;
  assert.equal(await checkpointCaixasRestauradas([box('A'),box('B')]),false);
  assert.equal(published,undefined);
});


test('migração repara registros recentes anteriores ao timestamp do snapshot sem varredura', async () => {
  globalThis.__readDoc=legacy([box('OLD')]);globalThis.__count=2;
  let documentsRead=0;
  globalThis.__readCaixas=async q=>{
    assert.equal(q.name,'caixas_base');
    if(q.constraints.some(item=>item.field==='updatedAt')) return {docs:[],size:0};
    const ordering=q.constraints.find(item=>item.order);
    assert.equal(ordering.order,'updatedAt');assert.equal(ordering.direction,'desc');
    assert.ok(q.constraints.find(item=>item.count).count<=200);
    documentsRead++;
    return {docs:[{id:'NEW',data:()=>box('NEW','537533658')}],size:1};
  };
  const result=await loadOptimized();
  assert.equal(result.length,2);assert.equal(documentsRead,1);
  assert.equal(result.find(item=>item.id==='NEW').pedido,'537533658');
});

test('falha nas caixas não descarta supervisores, separadores e lançamentos', async () => {
  globalThis.__readDoc=()=>({exists:()=>false});
  globalThis.__readCaixas=async q=>{
    const name=typeof q==='string'?q:q.name;
    const items={supervisores:[{id:'SUP',email:'supervisor@example.com'}],separadores:[{id:'SEP',nome:'Operador'}],lancamentos:[{id:'LAN',caixa:'123'}]}[name]||[];
    return {docs:items.map(item=>({id:item.id,data:()=>item})),size:items.length};
  };
  const result=await syncFromFirestore();
  assert.equal(result.separadores[0].id,'SEP');
  assert.equal(result.supervisores[0].id,'SUP');
  assert.equal(result.lancamentos[0].id,'LAN');
  assert.equal(result.caixas_base,undefined);
  assert.match(result.caixas_base_status.error,/cópia compacta válida/);
});

test('exclusão física consulta só tempos no período e propaga falha de confirmação',async()=>{
 globalThis.__deletedRefs=[];globalThis.__deleteFails=false;
 let captured;
 globalThis.__readCaixas=async q=>{captured=q;return {docs:[{id:'tempo',ref:'tempos_operacao/tempo'}]};};
 const filtro={inicio:'2026-10-23T03:00:00.000Z',fimExclusivo:'2026-10-24T03:00:00.000Z',operadorId:'s1'};
 assert.equal(await excluirTemposOperacaoFirestore(filtro),1);
 assert.equal(captured.name,'tempos_operacao');
 assert.ok(captured.constraints.some(c=>c.field==='operadorId'&&c.value==='s1'));
 assert.ok(captured.constraints.some(c=>c.field==='timestampConfirmacao'&&c.op==='<'&&c.value===filtro.fimExclusivo));
 assert.deepEqual(globalThis.__deletedRefs,['tempos_operacao/tempo']);
 globalThis.__deleteFails=true;
 await assert.rejects(excluirTemposOperacaoFirestore(filtro),/permission-denied/);
 globalThis.__deleteFails=false;
});

test('exclusão de lançamentos pagina todos os tempos antes de iniciar o lote',async()=>{
 const previous=process.env.FIRESTORE_BACKEND_TARGET;delete process.env.FIRESTORE_BACKEND_TARGET;
 try{
  globalThis.__deletedRefs=[];globalThis.__setRefs=[];globalThis.__deleteFails=false;
  const docs=Array.from({length:401},(_,i)=>({id:'time_'+i,data:()=>({operadorId:'operator',loteId:'batch'} )}));
  globalThis.__readDoc=ref=>{const item=docs.find(doc=>doc.id===ref.id);return item?snap(item.data()):{exists:()=>false};};
  let reads=0;globalThis.__readCaixas=async q=>{
   reads++;assert.equal(q.name,'tempos_operacao');assert.equal(q.constraints.find(c=>c.count)?.count,400);
   assert.equal(q.constraints.find(c=>c.order)?.order,'__name__');
   const cursor=q.constraints.find(c=>c.cursor)?.cursor,start=cursor?docs.indexOf(cursor)+1:0;
   return {docs:docs.slice(start,start+400)};
  };
  const result=await excluirLancamentosConfirmados(['launch'],[{operadorId:'operator',loteId:'batch',timestampConfirmacao:'2026-12-23T12:00:00Z'}]);
  assert.equal(reads,2);assert.equal(result.length,401);
  assert.equal(globalThis.__operations.filter(op=>op[0]==='set').length,401);
  assert.equal(globalThis.__operations.filter(op=>op[0]==='delete').length,1);
 }finally{if(previous===undefined)delete process.env.FIRESTORE_BACKEND_TARGET;else process.env.FIRESTORE_BACKEND_TARGET=previous;}
});
test('exclusão rejeita alteração concorrente de tempo antes de gravar',async()=>{
 const previous=process.env.FIRESTORE_BACKEND_TARGET;delete process.env.FIRESTORE_BACKEND_TARGET;
 try{
  globalThis.__operations=[];
  globalThis.__readCaixas=async()=>({docs:[{id:'time-1',data:()=>({operadorId:'operator',loteId:'batch',duration:1})}]});
  globalThis.__readDoc=()=>snap({operadorId:'operator',loteId:'batch',duration:2});
  await assert.rejects(excluirLancamentosConfirmados(['launch'],[{operadorId:'operator',loteId:'batch',timestampConfirmacao:'2026-12-23T12:00:00Z'}]),/alterado durante a exclusão/);
  assert.deepEqual(globalThis.__operations,[]);
 }finally{if(previous===undefined)delete process.env.FIRESTORE_BACKEND_TARGET;else process.env.FIRESTORE_BACKEND_TARGET=previous;}
});
test('exclusão sob excesso de tempos falha antes de qualquer gravação',async()=>{
 const previous=process.env.FIRESTORE_BACKEND_TARGET;delete process.env.FIRESTORE_BACKEND_TARGET;
 try{
  globalThis.__deletedRefs=[];globalThis.__setRefs=[];
  const docs=Array.from({length:500},(_,i)=>({id:'time_'+i,data:()=>({operadorId:'operator',loteId:'batch'})}));
  globalThis.__readCaixas=async q=>{const cursor=q.constraints.find(c=>c.cursor)?.cursor,start=cursor?docs.indexOf(cursor)+1:0;return {docs:docs.slice(start,start+400)};};
  await assert.rejects(excluirLancamentosConfirmados(['launch','launch2'],[{operadorId:'operator',loteId:'batch',timestampConfirmacao:'2026-12-23T12:00:00Z'}]),/Seleção muito grande/);
  assert.equal(globalThis.__deletedRefs.length,0);assert.equal(globalThis.__setRefs.length,0);
 }finally{if(previous===undefined)delete process.env.FIRESTORE_BACKEND_TARGET;else process.env.FIRESTORE_BACKEND_TARGET=previous;}
});


