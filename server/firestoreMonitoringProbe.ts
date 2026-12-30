/** Read-only Cloud Monitoring probe. Metrics are delayed and are NEVER used as an exact quota baseline. */
import {createSign} from 'node:crypto';

const monitoringScope='https://www.googleapis.com/auth/monitoring.read';
const allowedTokenUrl='https://oauth2.googleapis.com/token';
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');

export function parseMonitoringIdentity(raw:string|undefined,project:string){
 if(!raw)throw Error('MONITORING_CREDENTIAL_MISSING');
 let credentials:any;
 try{credentials=JSON.parse(raw);}catch{throw Error('MONITORING_CREDENTIAL_INVALID');}
 if(credentials?.type!=='service_account'||credentials?.project_id!==project||
    typeof credentials.client_email!=='string'||!credentials.client_email.endsWith('@'+project+'.iam.gserviceaccount.com')||
    typeof credentials.private_key!=='string'||!credentials.private_key.includes('BEGIN PRIVATE KEY')||
    credentials.token_uri!==allowedTokenUrl)throw Error('MONITORING_CREDENTIAL_INVALID');
 return credentials as {client_email:string;private_key:string;token_uri:string};
}

/** Expose only Google API's bounded canonical status/reason, never raw error text or credentials. */
export async function monitoringApiFailure(response:Response){
 let status='UNKNOWN',reason='UNKNOWN';
 try{
  type Detail={reason?:string;metadata?:{permission?:string}};
  const {error}=await response.json() as {error?:{status?:string;message?:string;details?:Detail[];errors?:Detail[]}};
  const known=['ACCESS_TOKEN_SCOPE_INSUFFICIENT','SERVICE_DISABLED','CONSUMER_INVALID','USER_PROJECT_DENIED','SECURITY_POLICY_VIOLATED','IAM_PERMISSION_DENIED','RATE_LIMIT_EXCEEDED','BILLING_DISABLED'];
  if(error?.status&&['PERMISSION_DENIED','INVALID_ARGUMENT','UNAUTHENTICATED','RESOURCE_EXHAUSTED','NOT_FOUND','UNAVAILABLE','INTERNAL'].includes(error.status))status=error.status;
  const details=[...(error?.details??[]),...(error?.errors??[])];
  const mentions=(p:string)=>details.some(d=>d?.metadata?.permission===p)||String(error?.message??'').includes(p);
  reason=mentions('monitoring.timeSeries.list')?'TIMESERIES_LIST_DENIED':
    mentions('serviceusage.services.use')?'SERVICE_USAGE_DENIED':
    known.find(r=>details.some(d=>d?.reason===r))??'UNKNOWN';
 }catch{}
 const category=response.status===403?'MONITORING_PERMISSION_DENIED':response.status===401?'MONITORING_UNAUTHENTICATED':response.status===400?'MONITORING_QUERY_INVALID':'MONITORING_API_UNAVAILABLE';
 return Error(category+':HTTP_'+response.status+':'+status+':'+reason);
}

export async function monitoringToken(options:{project:string;credentialsJson:string|undefined;fetcher?:typeof fetch;now?:()=>number}){
 const {project}=options;
 if(!/^[a-z][a-z0-9-]{4,29}$/.test(project))throw Error('MONITORING_PROJECT_INVALID');
 const identity=parseMonitoringIdentity(options.credentialsJson,project);
 const now=Math.floor((options.now?.()??Date.now())/1000);
 const header=encode({alg:'RS256',typ:'JWT'});
 const claims=encode({iss:identity.client_email,scope:monitoringScope,aud:allowedTokenUrl,iat:now,exp:now+900});
 const signingInput=header+'.'+claims;
 const signature=createSign('RSA-SHA256').update(signingInput).sign(identity.private_key,'base64url');
 const fetcher=options.fetcher??fetch;
 const tokenResponse=await fetcher(allowedTokenUrl,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:signingInput+'.'+signature}),signal:AbortSignal.timeout(12000)});
 if(!tokenResponse.ok)throw Error('MONITORING_TOKEN_DENIED');
 const token=await tokenResponse.json() as {access_token?:unknown};
 if(typeof token.access_token!=='string'||!token.access_token)throw Error('MONITORING_TOKEN_INVALID');
 return {token:token.access_token,fetcher};
}

export async function checkMonitoringAccess(options:{project:string;credentialsJson:string|undefined;fetcher?:typeof fetch;now?:()=>number}){
 const {project}=options;
 const {token,fetcher}=await monitoringToken(options);
 const endpoint='https://monitoring.googleapis.com/v3/projects/'+encodeURIComponent(project)+'/metricDescriptors?pageSize=1&filter='+encodeURIComponent('metric.type = starts_with("firestore.googleapis.com/")');
 const response=await fetcher(endpoint,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw await monitoringApiFailure(response);
 return {project,access:'ok' as const,quotaBaselineCertified:false as const};
}


/** Provider observation, not a certified quota counter. Never feed into reservation authorization. */
export async function observeFirestoreMetrics(options:{project:string;credentialsJson:string|undefined;fetcher?:typeof fetch;now?:()=>number}){
 const {project}=options;
 const {token,fetcher}=await monitoringToken(options);
 const now=options.now?.()??Date.now();
 const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
 const day=formatter.format(now);
 // Binary search the first millisecond of the Pacific day, including DST.
 let lo=now-26*3600000,start=now;
 while(lo<start){
  const mid=Math.floor((lo+start)/2);
  if(formatter.format(mid)===day)start=mid;
  else lo=mid+1;
 }
 if(start===now)throw Error('MONITORING_EMPTY_INTERVAL');
 const types={reads:'firestore.googleapis.com/document/read_count',writes:'firestore.googleapis.com/document/write_count',deletes:'firestore.googleapis.com/document/delete_count'} as const;
 const observations:Record<string,{reported:number|null;latestEnd:string|null;series:number}>={};
 for(const [kind,metric] of Object.entries(types)){
  const params=new URLSearchParams({'filter':'metric.type = "'+metric+'" AND project = "'+project+'"',view:'FULL','interval.startTime':new Date(start).toISOString(),'interval.endTime':new Date(now).toISOString(),'pageSize':'1000'});
  let pageToken='';let total=0;let latestEnd:string|null=null;let series=0,points=0;
  for(let page=0;page<10;page++){
   if(pageToken)params.set('pageToken',pageToken);else params.delete('pageToken');
   const endpoint='https://monitoring.googleapis.com/v3/projects/'+encodeURIComponent(project)+'/timeSeries?'+params.toString();
   const response=await fetcher(endpoint,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw await monitoringApiFailure(response);
   const payload=await response.json() as {timeSeries?:Array<{points?:Array<{interval?:{endTime?:string};value?:{int64Value?:string}}>}>,nextPageToken?:string;executionErrors?:unknown[];unreachable?:string[]};
   if(payload.executionErrors?.length||payload.unreachable?.length)throw Error('MONITORING_PARTIAL_RESPONSE');
   for(const row of payload.timeSeries??[]){
    series++;
    for(const point of row.points??[]){
     const n=point.value?.int64Value;
     if(typeof n!=='string'||!/^(0|[1-9]\d*)$/.test(n))throw Error('MONITORING_VALUE_INVALID');
     total+=Number(n);
     if(!Number.isSafeInteger(total))throw Error('MONITORING_VALUE_INVALID');
     const end=point.interval?.endTime;
     if(!end||!Number.isFinite(Date.parse(end))||Date.parse(end)<=start||Date.parse(end)>now)throw Error('MONITORING_INTERVAL_INVALID');
     points++;
     if(!latestEnd||Date.parse(end)>Date.parse(latestEnd))latestEnd=new Date(end).toISOString();
    }
   }
   pageToken=payload.nextPageToken||'';
   if(!pageToken)break;
   if(page===9)throw Error('MONITORING_PAGINATION_INCOMPLETE');
  }
  observations[kind]={reported:points?total:null,latestEnd,series};
 }
 return {project,day,observedAt:new Date(now).toISOString(),observations,quotaBaselineCertified:false as const};
}
