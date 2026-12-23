import {test} from 'node:test';
import assert from 'node:assert/strict';
import {executePlan} from '../scripts/cd-migration-executor.mjs';
const root='projects/cd-produtividade/databases/(default)/documents/';
const dataName=root+'supervisores/synthetic-user';
const receiptName=root+'_migration_receipts/p-0';
function fixture(){
 const write={update:{name:dataName,fields:{id:'synthetic-user'}}};
 const receipt={update:{name:receiptName,fields:{planId:'p',index:0,checksum:'s',count:1}}};
 const batch={index:0,checksum:'s',documents:1,chargedWrites:2,body:{writes:[write,receipt]}};
 return {plan:{planId:'p',batches:[batch]},batch,write,receipt};
}
test('pre-existing critical identity stops import before any business write',async()=>{
 const {plan}=fixture();let writes=0;
 await assert.rejects(executePlan(plan,{
  reserve:async()=>{},
  getReceipt:async name=>name===dataName?{id:'synthetic-user'}:null,
  commit:async()=>{writes++;throw Error('unexpected commit');},
  getDocuments:async()=>{throw Error('unexpected verification');},
 }),/destination_preoccupied/);
 assert.equal(writes,0);
});
test('previously committed batch resumes and verifies destination',async()=>{
 const {plan,write}=fixture();let writes=0;
 const result=await executePlan(plan,{
  reserve:async()=>{},
  getReceipt:async name=>name===receiptName?{planId:'p',index:0,checksum:'s',count:1}:name===dataName?{id:'synthetic-user'}:null,
  commit:async()=>{writes++;throw Error('unexpected commit');},
  getDocuments:async names=>names.map(name=>({name,fields:write.update.fields})),
  decode:x=>x,
 });
 assert.equal(writes,0);assert.deepEqual({committed:result.committed,resumed:result.resumed,verified:result.verified},{committed:0,resumed:1,verified:1});
});
test('conflicting receipt aborts before business writes',async()=>{
 const {plan}=fixture();let writes=0;
 await assert.rejects(executePlan(plan,{
  reserve:async()=>{},getReceipt:async name=>name===receiptName?{planId:'wrong'}:null,
  commit:async()=>{writes++;},getDocuments:async()=>[]
 }),/receipt_conflict/);
 assert.equal(writes,0);
});
test('empty critical destination permits create-only batch and readback',async()=>{
 const {plan,write,receipt}=fixture();let writes=0,completed=false;
 const result=await executePlan(plan,{
  reserve:async()=>{},
  getReceipt:async name=>completed&&name===receiptName?{planId:'p',index:0,checksum:'s',count:1}:null,
  commit:async body=>{writes++;assert.equal(body.writes.length,2);completed=true;return {writeResults:[{},{}]};},
  getDocuments:async names=>names.map(name=>({name,fields:write.update.fields})),
  decode:x=>x,
 });
 assert.equal(writes,1);assert.equal(result.verified,1);assert.equal(result.committed,1);
});

test('a collision in a LATER batch blocks the entire plan before first write',async()=>{
 const {plan,write,receipt}=fixture();
 const first={...plan.batches[0],index:0};
 const second={...plan.batches[0],index:1,checksum:'s2',body:{writes:[
   {update:{name:root+'separadores/synthetic-operator',fields:{id:'synthetic-operator'}}},
   {update:{name:root+'_migration_receipts/p-1',fields:{planId:'p',index:1,checksum:'s2',count:1}}}
 ]}};
 const attempts=[];
 await assert.rejects(executePlan({...plan,batches:[first,second]},{
  reserve:async()=>{},
  getReceipt:async name=>name===second.body.writes[0].update.name?{id:'synthetic-operator'}:null,
  commit:async body=>{attempts.push(body);throw Error('must not write');},
  getDocuments:async()=>[]
 }),/destination_preoccupied/);
 assert.equal(attempts.length,0);
});
test('missing data from a resumed receipt never passes final verification',async()=>{
 const {plan}=fixture();
 await assert.rejects(executePlan(plan,{
  reserve:async()=>{},
  getReceipt:async name=>name===receiptName?{planId:'p',index:0,checksum:'s',count:1}:null,
  getDocuments:async()=>[],
  commit:async()=>{throw Error('must not write');},
 }),/destination_incomplete/);
});
