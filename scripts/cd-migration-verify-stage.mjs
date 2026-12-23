// Independent receipt/count verification; no Redis or writes.
const project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2',root='projects/'+project+'/databases/(default)/documents',api='https://firestore.googleapis.com/v1/'+root,block='caixas-recentes-20261214-v1';
async function main(){
 const e=process.env;if(!e.CD_MIGRATION_FIREBASE_API_KEY||!e.CD_MIGRATION_FIREBASE_EMAIL||!e.CD_MIGRATION_FIREBASE_PASSWORD)throw Error('credentials_missing');
 const req=(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(15000)});
 const auth=await req('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(e.CD_MIGRATION_FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e.CD_MIGRATION_FIREBASE_EMAIL,password:e.CD_MIGRATION_FIREBASE_PASSWORD,returnSecureToken:true})});
 if(!auth.ok)throw Error('auth_failed');
 const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));
 if(a.localId!==uid||claims.sub!==uid||claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project)throw Error('identity_mismatch');
 const headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'};
 let gets=0;async function receipt(id){gets++;const r=await req(api+'/_migration_receipts/'+id,{headers});if(!r.ok)throw Error('receipt_http_'+r.status);return (await r.json()).fields;}
 const start=await receipt(block),end=await receipt(block+'-complete');
 const count=Number(start.count?.integerValue),checksum=start.checksum?.stringValue;
 if(count!==5000||!checksum||end.checksum?.stringValue!==checksum||Number(end.count?.integerValue)!==count||end.status?.stringValue!=='preliminary_only')throw Error('completion_invalid');
 let sum=0;
 for(let i=0;i<Math.ceil(count/249);i++){const b=await receipt(block+'-'+i),expected=Math.min(249,count-i*249);if(b.block?.stringValue!==block||Number(b.count?.integerValue)!==expected||!b.checksum?.stringValue)throw Error('batch_invalid');sum+=expected;}
 const r=await req(api+':runAggregationQuery',{method:'POST',headers,body:JSON.stringify({structuredAggregationQuery:{structuredQuery:{from:[{collectionId:'_migration_caixas_stage'}],where:{fieldFilter:{field:{fieldPath:'block'},op:'EQUAL',value:{stringValue:block}}}},aggregations:[{alias:'n',count:{}}]}})});
 if(!r.ok)throw Error('aggregation_http_'+r.status);const results=await r.json(),n=Number(results.find(x=>x.result?.aggregateFields?.n)?.result.aggregateFields.n.integerValue);
 if(n!==count||sum!==count)throw Error('count_mismatch');
 console.log(JSON.stringify({status:'verified_receipts_and_count',documents:n,receipts:gets,aggregationRequests:1,writes:0,redisCommands:0,contentAuditPending:true,productionActivated:false}));
}
main().catch(e=>{const m=String(e.message);console.error(/^[a-z_]+(?:\d+)?$/.test(m)?m:'verification_failed');process.exitCode=1;});
