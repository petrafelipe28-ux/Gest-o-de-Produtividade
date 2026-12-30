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

export async function checkMonitoringAccess(options:{project:string;credentialsJson:string|undefined;fetcher?:typeof fetch;now?:()=>number}){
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
 const endpoint='https://monitoring.googleapis.com/v3/projects/'+encodeURIComponent(project)+'/metricDescriptors?pageSize=1&filter='+encodeURIComponent('metric.type = starts_with("firestore.googleapis.com/")');
 const response=await fetcher(endpoint,{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error(response.status===403?'MONITORING_PERMISSION_DENIED':'MONITORING_API_UNAVAILABLE');
 return {project,access:'ok' as const,quotaBaselineCertified:false as const};
}
