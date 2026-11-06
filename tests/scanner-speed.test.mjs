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
 const c={crypto:{randomUUID},Date,Math,String,saving:false,batchSeparadorId:'s',selectedSeparadorId:'',activeSeparadores:[{id:'s',nome:'Teste'}],pendingScansRef:{current:new Map()},batchItemsRef:{current:[]},scanLockRef:{current:{code:'',time:0}},batchScanInputRef:{current:{value:'NEXT',focus:noop}},findDuplicateInBatch:code=>c.batchItemsRef.current.find(x=>x.caixa===code),findDuplicateInDb:()=>undefined,resolveAndProcessCaixaCode:()=>{calls++;return promise;},publishPendingScans:noop,playScannerBeep:noop,setFlashDuplicateAlert:noop,setDuplicateBlockedError:noop,setBatchItems:noop,setSaveError:noop,setBatchScanInput:()=>{throw Error('Cleared newer input');},addToast:noop,setLastScannedFeedback:noop,setSaveSuccess:noop,setTimeout:noop};
 vm.createContext(c);vm.runInContext(compiled,c);return {c,resolve,reject,calls:()=>calls};
}
const item={tempId:'1',caixa:'ABC',pedido:'P',itens:3,origem:'base',jaLancada:false};
test('pending appears immediately; repeated pending code performs one lookup',async()=>{const x=setup();const p=x.c.scan('ABC');assert.equal(x.c.pendingScansRef.current.size,1);await x.c.scan('ABC');assert.equal(x.calls(),1);x.resolve(item);await p;assert.equal(x.c.batchItemsRef.current.length,1);assert.equal(x.c.batchScanInputRef.current.value,'NEXT');});
test('known duplicate needs no remote lookup',async()=>{const x=setup();x.c.batchItemsRef.current=[item];await x.c.scan('ABC');assert.equal(x.calls(),0);assert.equal(x.c.batchItemsRef.current[0].jaLancada,true);});
test('cleared pending scan does not reappear',async()=>{const x=setup();const p=x.c.scan('ABC');x.c.pendingScansRef.current.clear();x.resolve(item);await p;assert.equal(x.c.batchItemsRef.current.length,0);});
test('failed lookup never becomes an avulso',async()=>{const x=setup();const p=x.c.scan('ABC');x.reject(Error('503'));await p;assert.equal(x.c.pendingScansRef.current.get('ABC').error,'503');assert.equal(x.c.batchItemsRef.current.length,0);});
test('server duplicate flag is honored with incomplete local history',async()=>{const x=setup();const p=x.c.scan('ABC');x.resolve({...item,jaLancada:true});await p;assert.equal(x.c.batchItemsRef.current[0].jaLancada,true);});
