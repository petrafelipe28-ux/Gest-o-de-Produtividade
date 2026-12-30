import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {probe} from '../scripts/firestore-impersonation-probe.mjs';

test('auth check never reads Firestore or reveals the credential',async()=>{
 const secret='synthetic-test-token';let requests=0;
 const report=await probe({mode:'auth',tokenProvider:async()=>secret,request:async()=>{requests++;throw Error('unexpected')}});
 assert.equal(report.status,'AUTENTICACAO_OK');assert.equal(requests,0);assert.doesNotMatch(JSON.stringify(report),/synthetic-test-token/);
});
test('sample makes exactly one fixed read and returns no document content',async()=>{
 const calls=[],secret='synthetic-test-token';
 const report=await probe({mode:'sample',tokenProvider:async()=>secret,now:()=>new Date('2026-12-29T00:00:00Z'),request:async(url,options)=>{
  calls.push({url,options});return {ok:true,json:async()=>({documents:[{name:'private-id',fields:{id:{stringValue:'private-content'}}}]})};
 }});
 assert.equal(calls.length,1);assert.equal(calls[0].options.method,'GET');assert.match(calls[0].url,/\/supervisores\?pageSize=1/);
 assert.equal(report.documentsReturned,1);assert.equal(report.writes,0);assert.doesNotMatch(JSON.stringify(report),/private|synthetic-test-token/);
});
test('invalid modes, credential failures, malformed results and access denial fail closed',async()=>{
 const noRequest=async()=>{throw Error('unexpected')};
 await assert.rejects(probe({mode:'write',tokenProvider:async()=>{throw Error('unexpected')},request:noRequest}),/MODO_INVALIDO/);
 await assert.rejects(probe({mode:'sample',tokenProvider:async()=>'',request:noRequest}),/IMPERSONACAO_FALHOU/);
 await assert.rejects(probe({mode:'sample',tokenProvider:async()=>'x',request:async()=>({ok:false,status:403})}),/LEITURA_FIRESTORE_FALHOU_403/);
 await assert.rejects(probe({mode:'sample',tokenProvider:async()=>'x',request:async()=>({ok:true,json:async()=>({documents:[{},{}]})})}),/RESPOSTA_INVALIDA/);
});
test('inventory uses only fixed read-only aggregation queries and suppresses partial reports on failure',async()=>{
 const seen=[];
 const report=await probe({mode:'inventory',tokenProvider:async()=>'synthetic-token',request:async(url,options)=>{
  seen.push({url,options});return {ok:true,json:async()=>[{result:{aggregateFields:{n:{integerValue:'3'}}}}]};
 }});
 assert.equal(seen.length,14);assert.equal(report.readRequests,14);assert.equal(report.counts.supervisores,3);
 assert.ok(seen.every(item=>item.options.method==='POST'&&item.url.endsWith('documents:runAggregationQuery')));
 assert.ok(seen.every(item=>JSON.parse(item.options.body).structuredAggregationQuery.aggregations[0].count));
 assert.doesNotMatch(JSON.stringify(report),/synthetic-token/);
 let count=0;
 await assert.rejects(probe({mode:'inventory',tokenProvider:async()=>'x',request:async()=>++count===2?{ok:false,status:403}:{ok:true,json:async()=>[{result:{aggregateFields:{n:{integerValue:'1'}}}}]}}),/LEITURA_FIRESTORE_FALHOU_403/);
 assert.equal(count,2);
});
test('staging audit checks parts and encrypted digest without publishing rows, tokens or a root claim',async()=>{
 const hash=s=>createHash('sha256').update(s).digest('hex');
 const str=value=>({stringValue:value}),integer=value=>({integerValue:String(value)});
 const compactId='a'.repeat(64),payload=JSON.stringify([{kind:'base',row:{id:'private-id',caixa:'private-box',pedido:'private-order',itens:4}}]);
 const encrypted='synthetic-encrypted-payload',archiveId=hash(encrypted);
 const compact={name:'root/'+compactId,fields:{status:str('preliminary_verified'),digest:str(compactId),parts:integer(1),count:integer(1),baseCount:integer(1),overlayCount:integer(0),source:str('redis_durable_plus_additive_overlay')}};
 const archive={name:'root/'+archiveId,fields:{status:str('preliminary_not_canonical'),digest:str(archiveId),parts:integer(1),format:str('operational-preliminary-v1')}};
 let corrupt=false;const seen=[];
 const request=async(url,options)=>{
  seen.push({url,method:options.method});let body;
  if(url.includes('_migration_compact_caixas?pageSize='))body={documents:[compact]};
  else if(url.includes('_migration_operational_archive?pageSize='))body={documents:[archive]};
  else if(url.endsWith(`${compactId}-p0`))body={fields:{payload:str(payload),checksum:str(corrupt?'0'.repeat(64):hash(payload)),index:integer(0),snapshot:str(compactId),count:integer(1)}};
  else if(url.endsWith(`${archiveId}-p0`))body={fields:{payload:str(encrypted),checksum:str(hash(encrypted)),index:integer(0)}};
  else throw Error('unexpected endpoint');
  return {ok:true,json:async()=>body};
 };
 const input={mode:'staging',tokenProvider:async()=>'synthetic-token',request};
 const report=await probe(input);
 assert.equal(report.readRequests,4);assert.equal(report.compact.verifiedRows,1);
 assert.equal(report.compact.rootCommitment,'not_verified_overlay_receipts_missing');
 assert.equal(report.archive.decryption,'not_performed');assert.equal(report.writes,0);
 assert.ok(seen.every(item=>item.method==='GET'));
 assert.doesNotMatch(JSON.stringify(report),/private|synthetic-token|synthetic-encrypted-payload/);
 corrupt=true;await assert.rejects(probe(input),/STAGING_PARTE_INVALIDA/);
});
test('roster diagnostics paginate and report only aggregate issues, never identity or credentials',async()=>{
 const str=value=>({stringValue:value}),bool=value=>({booleanValue:value}),seen=[];
 const supervisor=(id,email)=>({name:'root/'+id,fields:{id:str(id),name:str('private-name'),email:str(email),role:str('administrador'),passwordHash:str('private-hash'),passwordSalt:str('private-salt')}});
 const request=async(url,options)=>{
  seen.push({url,method:options.method});
  const body=url.includes('/supervisores?')?(url.includes('pageToken=')?{documents:[supervisor('s2','USER@example.com')]}:{documents:[supervisor('s1','user@example.com')],nextPageToken:'opaque'}):
   {documents:[{name:'root/op1',fields:{id:str('op1'),nome:str('private-operator'),ativo:bool(true)}}]};
  return {ok:true,json:async()=>body};
 };
 const report=await probe({mode:'roster',tokenProvider:async()=>'private-token',request});
 assert.equal(report.collections.supervisores.documents,2);assert.equal(report.collections.supervisores.duplicateEmails,1);
 assert.equal(report.collections.supervisores.pages,2);assert.equal(seen.length,3);
 assert.equal(report.collections.separadores.invalid,0);assert.equal(report.identityProvider,'not_checked');assert.equal(report.writes,0);
 assert.ok(seen.every(item=>item.method==='GET'));
 assert.ok(seen.every(item=>!item.url.includes('passwordHash')&&!item.url.includes('passwordSalt')));
 assert.equal(report.credentials,'not_read');
 assert.doesNotMatch(JSON.stringify(report),/private|example\.com|s1|s2/);
});
