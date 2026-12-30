// Cloud Monitoring observations only; not a complete billing or quota ledger.
const path=require('node:path');
const auth=require(path.join(process.env.FIREBASE_TOOLS_DIR||path.join(process.env.LOCALAPPDATA||'','npm-cache','_npx','ba4f1959e38407b5','node_modules','firebase-tools'),'lib','auth.js'));
(async()=>{
 const account=auth.getProjectDefaultAccount(process.cwd());if(!account?.tokens?.refresh_token)throw Error('cli_identity_missing');
 const credential=await auth.getAccessToken(account.tokens.refresh_token,['https://www.googleapis.com/auth/cloud-platform']);if(!credential?.access_token)throw Error('cli_token_missing');
 const end=new Date(),start=new Date(end.getTime()-24*60*60*1000),out={};
 for(const kind of ['read','write','delete']){
  const q=new URLSearchParams({'filter':`metric.type="firestore.googleapis.com/document/${kind}_ops_count" AND resource.type="firestore.googleapis.com/Database" AND resource.labels.database_id="(default)"`,'interval.startTime':start.toISOString(),'interval.endTime':end.toISOString(),'view':'FULL','pageSize':'1000'});
  const r=await fetch('https://monitoring.googleapis.com/v3/projects/cd-produtividade/timeSeries?'+q,{headers:{Authorization:'Bearer '+credential.access_token},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('monitoring_http_'+r.status);const body=await r.json();if(body.nextPageToken)throw Error('monitoring_pagination_required');
  let total=0,points=0;for(const series of body.timeSeries||[])for(const point of series.points||[]){const n=Number(point.value?.int64Value);if(!Number.isSafeInteger(n)||n<0)throw Error('monitoring_invalid_value');total+=n;points++;}out[kind]={total,points};
 }
 console.log(JSON.stringify({status:'monitoring_observed',window:'last_24_hours_not_quota_day',end:end.toISOString(),operations:out,limitations:'delayed_successful_operations_only_not_available_quota',writes:0}));
})().catch(e=>{const m=String(e?.message||'');console.error(/^[a-z_0-9]+$/.test(m)?m:'monitoring_unavailable');process.exitCode=1;});
