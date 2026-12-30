import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {checkMonitoringAccess,observeFirestoreMetrics,monitoringApiFailure,parseMonitoringIdentity} from '../server/firestoreMonitoringProbe.ts';

const project='cd-produtividade';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const credentials=JSON.stringify({type:'service_account',project_id:project,client_email:'test@cd-produtividade.iam.gserviceaccount.com',private_key:privateKey,token_uri:'https://oauth2.googleapis.com/token'});

test('monitoring identity rejects missing, invalid and cross-project credentials',()=>{
 assert.throws(()=>parseMonitoringIdentity(undefined,project),/MONITORING_CREDENTIAL_MISSING/);
 assert.throws(()=>parseMonitoringIdentity('not json',project),/MONITORING_CREDENTIAL_INVALID/);
 assert.throws(()=>parseMonitoringIdentity(credentials,'other-project'),/MONITORING_CREDENTIAL_INVALID/);
});

test('monitoring probe only reads metric descriptors and never certifies a quota baseline',async()=>{
 const requests=[];
 const result=await checkMonitoringAccess({project,credentialsJson:credentials,now:()=>Date.parse('2026-12-30T12:00:00Z'),fetcher:async(url,options)=>{
  requests.push({url:String(url),method:options?.method??'GET',authorization:options?.headers?.Authorization});
  if(String(url).includes('/token'))return {ok:true,json:async()=>({access_token:'test-token'})};
  return {ok:true,json:async()=>({metricDescriptors:[]})};
 }});
 assert.deepEqual(result,{project,access:'ok',quotaBaselineCertified:false});
 assert.equal(requests.length,2);
 assert.equal(requests[0].method,'POST');
 assert.equal(requests[1].method,'GET');
 assert.equal(requests[1].authorization,'Bearer test-token');
 assert.match(requests[1].url,/metricDescriptors/);
});

test('monitoring probe fails closed on denied permissions',async()=>{
 await assert.rejects(checkMonitoringAccess({project,credentialsJson:credentials,fetcher:async url=>String(url).includes('/token')?{ok:true,json:async()=>({access_token:'test'})}:{ok:false,status:403}}),/MONITORING_PERMISSION_DENIED/);
});


test('monitoring observations sum provider points but never certify a quota baseline',async()=>{
 const usage=await observeFirestoreMetrics({project,credentialsJson:credentials,now:()=>Date.parse('2026-12-30T12:00:00Z'),fetcher:async(url)=>{
  if(String(url).includes('/token'))return {ok:true,json:async()=>({access_token:'test-token'})};
  return {ok:true,json:async()=>({timeSeries:[{points:[{value:{int64Value:'7'},interval:{endTime:'2026-12-30T11:00:00Z'}}]}]})};
 }});
 assert.equal(usage.day,'2026-12-30');
 assert.equal(usage.observations.reads.reported,7);
 assert.equal(usage.observations.writes.reported,7);
 assert.equal(usage.observations.deletes.reported,7);
 assert.equal(usage.quotaBaselineCertified,false);
});

test('empty monitoring series is unknown, not zero',async()=>{
 const usage=await observeFirestoreMetrics({project,credentialsJson:credentials,now:()=>Date.parse('2026-12-30T12:00:00Z'),fetcher:async(url)=>String(url).includes('/token')?{ok:true,json:async()=>({access_token:'test'})}:{ok:true,json:async()=>({timeSeries:[]})}});
 assert.equal(usage.observations.reads.reported,null);
 assert.equal(usage.quotaBaselineCertified,false);
});


test('Monitoring rejection exposes canonical status and reason, never raw messages',async()=>{
 const failure=await monitoringApiFailure({status:403,json:async()=>({error:{status:'PERMISSION_DENIED',message:'private credential leaked',details:[{reason:'ACCESS_TOKEN_SCOPE_INSUFFICIENT'}]}})});
 assert.equal(failure.message,'MONITORING_PERMISSION_DENIED:HTTP_403:PERMISSION_DENIED:ACCESS_TOKEN_SCOPE_INSUFFICIENT');
 assert.equal(failure.message.includes('private'),false);
});
