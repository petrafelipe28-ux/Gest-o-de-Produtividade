import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
const s=await readFile('src/components/LancamentosView.tsx','utf8');
const compiled=(await transform(s.slice(s.indexOf('  const handleAddBatchCode = async'),s.indexOf('  // Continuous scanner:')).replace('const handleAddBatchCode =','globalThis.scan ='),{loader:'ts'})).code;
function setup(){
 let resolve,reject,calls=0;const promise=new Promise((y,n)=>{resolve=y;reject=n;});const noop=()=>{};
 const c={draftReadyRef:{current:true},draftOwnerRef:{current:'fixture-one'},persistDraft:()=>true,publishBatchItems:()=>{},crypto:{randomUUID},Date,Math,String,saving:false,batchSeparadorId:'s',selectedSeparadorId:'',activeSeparadores:[{id:'s',nome:'Teste'}],pendingScansRef:{current:new Map()},batchItemsRef:{current:[]},scanLockRef:{current:{code:'',time:0}},batchScanInputRef:{current:{value:'NEXT',focus:noop}},findDuplicateInBatch:code=>c.batchItemsRef.current.find(x=>x.caixa===code),findDuplicateInDb:()=>undefined,resolveAndProcessCaixaCode:()=>{calls++;return promise;},publishPendingScans:noop,playScannerBeep:noop,setFlashDuplicateAlert:noop,setDuplicateBlockedError:noop,setBatchItems:noop,setSaveError:noop,setBatchScanInput:()=>{throw Error('Cleared newer input');},addToast:noop,setLastScannedFeedback:noop,setSaveSuccess:noop,setTimeout:noop};
 Object.assign(c, { pendingConfirmationId: () => randomUUID(), completeConfirmation: noop });
 vm.createContext(c);vm.runInContext(compiled,c);return {c,resolve,reject,calls:()=>calls};
}
const item={tempId:'1',caixa:'ABC',pedido:'P',itens:3,origem:'base',jaLancada:false};
test('pending appears immediately; repeated pending code performs one lookup',async()=>{const x=setup();const p=x.c.scan('ABC');assert.equal(x.c.pendingScansRef.current.size,1);await x.c.scan('ABC');assert.equal(x.calls(),1);x.resolve(item);await p;assert.equal(x.c.batchItemsRef.current.length,1);assert.equal(x.c.batchScanInputRef.current.value,'NEXT');});
test('known duplicate needs no remote lookup',async()=>{const x=setup();x.c.batchItemsRef.current=[item];await x.c.scan('ABC');assert.equal(x.calls(),0);assert.equal(x.c.batchItemsRef.current[0].jaLancada,true);});
test('cleared pending scan does not reappear',async()=>{const x=setup();const p=x.c.scan('ABC');x.c.pendingScansRef.current.clear();x.resolve(item);await p;assert.equal(x.c.batchItemsRef.current.length,0);});
test('failed lookup never becomes an avulso',async()=>{const x=setup();const p=x.c.scan('ABC');x.reject(Error('503'));await p;assert.equal(x.c.pendingScansRef.current.get('ABC').error,'503');assert.equal(x.c.batchItemsRef.current.length,0);});
test('server duplicate flag is honored with incomplete local history',async()=>{const x=setup();const p=x.c.scan('ABC');x.resolve({...item,jaLancada:true});await p;assert.equal(x.c.batchItemsRef.current[0].jaLancada,true);});
const confirmation = (await transform(s.slice(s.indexOf('  const handleConfirmBatchLaunch = async'),s.indexOf('  // Edit Modal Handlers')).replace('const handleConfirmBatchLaunch =','globalThis.confirm ='),{loader:'ts'})).code;
test('rapid confirm clicks send one request and scans arriving during it stay queued', async () => {
 const {c}=setup(); let finish, calls=0;
 const first={...item}, next={...item,tempId:'new',caixa:'NEXT'};
 Object.assign(c,{submittingBatchRef:{current:false},retryBatchRef:{current:null},batchObs:'',separadores:[],setSaving:()=>{},setBatchObs:()=>{},
   addLancamentoBatch:()=>{calls++;return new Promise(resolve=>{finish=resolve;});}});
 c.batchItemsRef.current=[first];vm.runInContext(confirmation,c);
 const result=c.confirm();await c.confirm();
 assert.equal(calls,1);
 c.batchItemsRef.current=[next,first];
 finish({totalInserted:1,lancamentos:[]});await result;
 assert.deepEqual([...c.batchItemsRef.current],[next]);
});
test('confirmation timeout leaves the whole queue in place', async () => {
 const {c}=setup();
 Object.assign(c,{submittingBatchRef:{current:false},retryBatchRef:{current:null},batchObs:'',setSaving:()=>{},addLancamentoBatch:async()=>{throw Error('timeout');}});
 c.batchItemsRef.current=[item];vm.runInContext(confirmation,c);
 await c.confirm();
 assert.deepEqual(c.batchItemsRef.current,[item]);
 assert.equal(c.submittingBatchRef.current,false);
});
test('after a lost response, a new scan does not change the retry payload', async () => {
 const {c}=setup(); const calls=[];
 Object.assign(c,{submittingBatchRef:{current:false},retryBatchRef:{current:null},batchObs:'',separadores:[],
   setSaving:()=>{},setBatchObs:()=>{},addLancamentoBatch:async (payload, id)=>{
     calls.push({ payload, id });
     if(calls.length===1) throw Error('timeout');
     return {totalInserted:1,lancamentos:[]};
   }});
 const next={...item,tempId:'next',caixa:'NEXT'};
 c.batchItemsRef.current=[item];vm.runInContext(confirmation,c);await c.confirm();
 c.batchItemsRef.current=[next,item];await c.confirm();
 assert.equal(calls.length, 2);
 assert.equal(calls[0].payload, calls[1].payload);
 assert.equal(calls[0].id, calls[1].id);
 assert.deepEqual([...c.batchItemsRef.current],[next]);
});

test('if local storage fails after a server receipt, the same attempt stays queued', async () => {
 const {c} = setup();
 let saved = 0;
 let completed = false;
 Object.assign(c, {
   submittingBatchRef: {current:false}, retryBatchRef:{current:null}, batchObs:'', setSaving:()=>{},
   persistDraft: () => ++saved < 3,
   addLancamentoBatch: async () => ({totalInserted:1,lancamentos:[]}),
   completeConfirmation: () => { completed = true; },
 });
 c.batchItemsRef.current = [item];
 vm.runInContext(confirmation, c);
 await c.confirm();
 assert.equal(saved, 3);
 assert.equal(completed, false);
 assert.deepEqual(c.batchItemsRef.current, [item]);
 assert.ok(c.retryBatchRef.current.confirmationId);
});

test('a lookup completed after changing accounts cannot enter the new account queue',async()=>{
 const x=setup();const p=x.c.scan('ABC');x.c.draftOwnerRef.current='fixture-two';x.resolve(item);await p;
 assert.equal(x.c.batchItemsRef.current.length,0);
});
test('failed durable storage blocks scans and requests',async()=>{
 const x=setup();x.c.persistDraft=()=>false;await x.c.scan('ABC');assert.equal(x.calls(),0);
});
test('oversized scan codes and a full queue are rejected before remote lookup',async()=>{
 const x=setup();await x.c.scan('A'.repeat(101));assert.equal(x.calls(),0);
 x.c.batchItemsRef.current=Array.from({length:5000},()=>item);
 await x.c.scan('NEXT');assert.equal(x.calls(),0);
});
