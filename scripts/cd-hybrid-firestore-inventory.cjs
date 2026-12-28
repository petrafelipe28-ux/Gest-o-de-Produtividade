// Bounded IAM read-only inventory. Output is counts only; field values never leave
// this process. A sample reaching the limit is explicitly not a total.
const path=require('node:path');
const target='https://firestore.googleapis.com/v1/projects/cd-produtividade/databases/(default)/documents:runQuery';
const collections=['supervisores','separadores','reinicios_produtividade','tempos_ociosos','lancamentos'];
const limit=20;
function summarize(name,rows){
 const documents=rows.filter(row=>row.document).map(row=>row.document);
 const result={sample:documents.length,complete:documents.length<limit};
 if(name==='supervisores'){
  const present=(field)=>documents.filter(doc=>typeof doc.fields?.[field]?.stringValue==='string'&&doc.fields[field].stringValue.length>0).length;
  result.nonemptyHash=present('passwordHash');result.nonemptySalt=present('passwordSalt');
  result.credentialsVerified=false;
 }
 return result;
}
async function main(){
 if(!process.argv.includes('--run'))throw Error('explicit_run_required');
 const toolDir=process.env.FIREBASE_TOOLS_DIR||path.join(process.env.LOCALAPPDATA||'','npm-cache','_npx','ba4f1959e38407b5','node_modules','firebase-tools');
 const auth=require(path.join(toolDir,'lib','auth.js'));
 const account=auth.getProjectDefaultAccount(process.cwd());
 if(!account?.tokens?.refresh_token)throw Error('cli_identity_missing');
 const token=await auth.getAccessToken(account.tokens.refresh_token,['https://www.googleapis.com/auth/cloud-platform']);
 if(!token?.access_token)throw Error('cli_token_missing');
 const data={};let requests=0;
 for(const name of collections){
  const fields=name==='supervisores'?['passwordHash','passwordSalt']:['id'];
  const query={structuredQuery:{from:[{collectionId:name}],select:{fields:fields.map(fieldPath=>({fieldPath}))},limit}};
  requests++;
  const response=await fetch(target,{method:'POST',headers:{Authorization:`Bearer ${token.access_token}`,'Content-Type':'application/json'},body:JSON.stringify(query),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error(`firestore_http_${response.status}`);
  const rows=await response.json();if(!Array.isArray(rows))throw Error('response_invalid');
  data[name]=summarize(name,rows);
 }
 console.log(JSON.stringify({project:'cd-produtividade',database:'(default)',requests,maximumDocumentReads:collections.length*limit,scope:'top_level_bounded_samples',credentialsVerified:false,data,writes:0}));
}
if(require.main===module)main().catch(error=>{const code=String(error?.message||'');console.error(/^(explicit_run_required|cli_identity_missing|cli_token_missing|response_invalid|firestore_http_\d+)$/.test(code)?code:'readonly_inventory_unavailable');process.exitCode=1;});
module.exports={summarize};
