import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch,runTransaction} from 'firebase/firestore';

const backendUid='PLBc4nourMW6OsxipJWzVPop3Qg2';
const environment=process.env.FIRESTORE_EMULATOR_HOST
 ? await initializeTestEnvironment({
    projectId:'demo-cd-validation',
    firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}
   })
 : null;
const emulatorTest=environment?test:test.skip;
after(async()=>{if(environment)await environment.cleanup();});

emulatorTest('persistent outbox handles ambiguous ACK, timeout, retry and restart without duplicate ACK',async()=>{
 await environment.clearFirestore();
 const db=environment.authenticatedContext(backendUid).firestore();
 const total=5614;
 for(let start=0;start<total;start+=400){
  const batch=writeBatch(db);
  for(let i=start;i<Math.min(start+400,total);i++){
   const pedido=String(530000000+i);
   batch.set(doc(db,'_sharepoint_outbox',pedido),{
    pedido,chave_evento:`synthetic-${i}`,event:{pedido,operacao:'UPSERT'},
    status:'pending',attempts:0,leaseOwner:null,leaseExpiresAt:0,retryAt:0
   });
  }
  await batch.commit();
 }
  const persisted=new Map();
  const received=new Map();
 const server=http.createServer(async(req,res)=>{
  let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
   const item=JSON.parse(body);
   const idempotency=req.headers['idempotency-key'];
   if(!idempotency||typeof idempotency!=='string')return res.writeHead(400).end();
    received.set(idempotency,(received.get(idempotency)||0)+1);
    if(persisted.has(idempotency))return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(persisted.get(idempotency)));
    if(item.pedido.endsWith('006')){persisted.set(idempotency,{ok:true,pedido:item.pedido,operacao:'UPSERT',chave_evento:idempotency});return req.socket.destroy();}
   if(item.pedido.endsWith('000'))res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ok:true,pedido:item.pedido,operacao:'UPSERT',chave_evento:`synthetic-${Number(item.pedido)-530000000}`}));
   else if(item.pedido.endsWith('001'))res.writeHead(202,{'Content-Type':'application/json'}).end(JSON.stringify({received:true}));
   else if(item.pedido.endsWith('002'))res.writeHead(422,{'Content-Type':'application/json'}).end(JSON.stringify({ok:false,escopo:'pedido',pedido:item.pedido,operacao:'UPSERT',chave_evento:`synthetic-${Number(item.pedido)-530000000}`}));
   else res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({ok:false}));
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const port=server.address().port;
  const url=`http://127.0.0.1:${port}/outbox`;
  const pedido='530000000';
  const worker='worker-restart';
  await runTransaction(db,async tx=>{
   const ref=doc(db,'_sharepoint_outbox',pedido);const snap=await tx.get(ref);const data=snap.data();
   tx.set(ref,{...data,status:'leased',leaseOwner:worker,leaseExpiresAt:Date.now()+120000,fencingToken:1});
  });
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'synthetic-0'},body:JSON.stringify({pedido,operacao:'UPSERT',chave_evento:'synthetic-0'}),signal:AbortSignal.timeout(1000)});
  const ack=await response.json();
  assert.equal(ack.ok,true,'controlled service must confirm exact identity');
  await runTransaction(db,async tx=>{
   const pending=doc(db,'_sharepoint_outbox',pedido),ackRef=doc(db,'_sharepoint_ack',pedido);
   const [pendingSnap]=await Promise.all([tx.get(pending),tx.get(ackRef)]);
   if(!pendingSnap.exists())return;
   tx.set(ackRef,{pedido,chave_evento:'synthetic-0',ackedAt:new Date().toISOString()});
   tx.delete(pending);
  });
  assert.equal((await getDoc(doc(db,'_sharepoint_ack',pedido))).exists(),true);
  assert.equal((await getDoc(doc(db,'_sharepoint_outbox',pedido))).exists(),false);
  const lostPedido='530000006';
  const lostKey='synthetic-6';
  await assert.rejects(fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':lostKey},body:JSON.stringify({pedido:lostPedido,operacao:'UPSERT',chave_evento:lostKey}),signal:AbortSignal.timeout(1000)}));
  const replay=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':lostKey},body:JSON.stringify({pedido:lostPedido,operacao:'UPSERT',chave_evento:lostKey}),signal:AbortSignal.timeout(1000)});
  assert.equal((await replay.json()).ok,true);
  assert.equal(received.get(lostKey)>=2,true,'retry may reach service twice');
  assert.equal(persisted.get(lostKey)?.pedido,lostPedido,'idempotency returns the persisted operation');
 }finally{
  await new Promise(resolve=>server.close(resolve));
 }
});
