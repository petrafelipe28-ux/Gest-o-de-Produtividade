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
    typeof credentials.client_email!=='string'||!credentials.client_email.endsWith('.iam.gserviceaccount.com')||
    typeof credentials.private_key!=='string'||!credentials.private_key.includes('BEGIN PRIVATE KEY')||
    credentials.token_uri!==allowedTokenUrl)throw Error('MONITORING_CREDENTIAL_INVALID');
 return credentials as {client_email:string;private_key:string;token_uri:string};
}

/** Expose only Google API's bounded canonical status/reason, never raw error text or credentials. */
export async function monitoringApiFailure(response:Response){
 let status='UNKNOWN',reason='UNKNOWN';
 try{
  const data=await response.json() as {error?:{status?:unknown;details?:Array<{reason?:unknown}>;errors?:Array<{reason?:unknown}>}};
  const safe=(value:unknown)=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(value)?value:'UNKNOWN';
  status=safe(data.error?.status);
  reason=safe(data.error?.details?.[0]?.reason??data.error?.errors?.[0]?.reason);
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
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
 // Find the operational-day start in UTC; DST changes are handled by Intl, not fixed offsets.
 let start=now-30*3600000;
 for(let t=now;t>=start;t-=60000){
  if(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t))!==day){start=t+60000;break;}
 }
 const types={reads:'firestore.googleapis.com/document/read_count',writes:'firestore.googleapis.com/document/write_count',deletes:'firestore.googleapis.com/document/delete_count'} as const;
 const observations:Record<string,{reported:number|null;latestEnd:string|null;series:number}>={};
 for(const [kind,metric] of Object.entries(types)){
  const params=new URLSearchParams({'filter':'metric.type = "'+metric+'"','interval.startTime':new Date(start).toISOString(),'interval.endTime':new Date(now).toISOString(),'pageSize':'1000'});
  let pageToken='';let total=0;let latestEnd:string|null=null;let series=0;
  for(let page=0;page<10;page++){
   if(pageToken)params.set('pageToken',pageToken);else params.delete('pageToken');
   const endpoint='https://monitoring.googleapis.com/v3/projects/'+encodeURIComponent(project)+'/timeSeries?'+params.toString();
   const response=await fetcher(endpoint,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw await monitoringApiFailure(response);
   const payload=await response.json() as {timeSeries?:Array<{points?:Array<{interval?:{endTime?:string};value?:{int64Value?:string}}>}>,nextPageToken?:string};
   for(const row of payload.timeSeries??[]){
    series++;
    for(const point of row.points??[]){
     const n=point.value?.int64Value;
     if(typeof n!=='string'||!/^(0|[1-9]\d*)$/.test(n))throw Error('MONITORING_VALUE_INVALID');
     total+=Number(n);
     if(!Number.isSafeInteger(total))throw Error('MONITORING_VALUE_INVALID');
     const end=point.interval?.endTime;
     if(end&&(!latestEnd||end>latestEnd))latestEnd=end;
    }
   }
   pageToken=payload.nextPageToken||'';
   if(!pageToken)break;
   if(page===9)throw Error('MONITORING_PAGINATION_INCOMPLETE');
  }
  observations[kind]={reported:series?total:null,latestEnd,series};
 }
 return {project,day,observedAt:new Date(now).toISOString(),observations,quotaBaselineCertified:false as const};
}
