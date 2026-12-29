import {test} from 'node:test';
import assert from 'node:assert/strict';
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
