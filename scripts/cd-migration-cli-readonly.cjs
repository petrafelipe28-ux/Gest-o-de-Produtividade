// Bounded read-only inventory using an existing Firebase CLI OAuth session.
// OAuth is governed by IAM, not Firestore Security Rules. No token is printed.
const path=require('node:path');
const {createHash}=require('node:crypto');
const project='cd-produtividade', database='(default)';
const base=`https://firestore.googleapis.com/v1/projects/${project}/databases/${database}/documents`;
const block='caixas-recentes-20261214-v1';
const toolDir=process.env.FIREBASE_TOOLS_DIR||path.join(process.env.LOCALAPPDATA||'','npm-cache','_npx','ba4f1959e38407b5','node_modules','firebase-tools');
const auth=require(path.join(toolDir,'lib','auth.js'));
async function main(){
 if(process.argv.includes('--decrypt-archive')&&!process.env.CD_MIGRATION_ARCHIVE_PASSWORD)throw Error('archive_password_missing');
 const account=auth.getProjectDefaultAccount(process.cwd());
 if(!account?.tokens?.refresh_token)throw Error('cli_identity_missing');
 const credentials=await auth.getAccessToken(account.tokens.refresh_token,['https://www.googleapis.com/auth/cloud-platform']);
 if(!credentials?.access_token)throw Error('cli_token_missing');
 const headers={Authorization:`Bearer ${credentials.access_token}`,'Content-Type':'application/json'};
 let requests=0;
 async function read(relative,options={}){
  if(++requests>(process.argv.includes('--verify-compact')?61:45))throw Error('read_limit_exceeded');
  const method=options.method||'GET';
  if(method!=='GET'&&!(method==='POST'&&relative===':runAggregationQuery'))throw Error('read_only_guard');
  const response=await fetch(base+relative,{...options,method,headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(response.status===404)return null;
  if(!response.ok)throw Error(`firestore_http_${response.status}`);
  return response.json();
 }
 if(process.argv.includes('--verify-archive')||process.argv.includes('--decrypt-archive')){
  const id='aa8d392efb613825dd6b8135bd8c60cd76607768ead5aa95b6218fc33bb74ab7',prefix='/_migration_operational_archive/'+id;
  const manifest=await read(prefix),m=manifest?.fields||{},parts=Number(m.parts?.integerValue);
  if(m.digest?.stringValue!==id||m.status?.stringValue!=='preliminary_not_canonical'||!Number.isSafeInteger(parts)||parts<1||parts>40||!m.salt?.stringValue||!m.iv?.stringValue||!m.tag?.stringValue)throw Error('archive_manifest_invalid');
  const hashes=createHash('sha256'),chunks=[];let payloadBytes=0;
  for(let i=0;i<parts;i++){
   const part=await read(prefix+'-p'+i),f=part?.fields||{},raw=f.payload?.stringValue;
   if(typeof raw!=='string'||Number(f.index?.integerValue)!==i||Buffer.byteLength(raw)>300000||createHash('sha256').update(raw).digest('hex')!==f.checksum?.stringValue)throw Error('archive_part_invalid');
   payloadBytes+=Buffer.byteLength(raw);hashes.update(raw);if(process.argv.includes('--decrypt-archive'))chunks.push(raw);
  }
  if(hashes.digest('hex')!==id)throw Error('archive_digest_invalid');
  if(process.argv.includes('--decrypt-archive')){
   const {auditEncryptedArchive}=await import('./cd-migration-archive-audit.mjs');
   const audit=auditEncryptedArchive({payload:chunks.join(''),salt:m.salt.stringValue,iv:m.iv.stringValue,tag:m.tag.stringValue,digest:id},process.env.CD_MIGRATION_ARCHIVE_PASSWORD);
   console.log(JSON.stringify({project,database,requests,parts,payloadBytes,partChecksums:'verified',encryptedDigest:'verified',audit,writes:0}));return;
  }
  console.log(JSON.stringify({project,database,requests,parts,payloadBytes,partChecksums:'verified',partIndices:'verified',encryptedDigest:'verified',metadataAuthentication:'requires_successful_decryption',decryption:'not_performed',content:'not_verified',writes:0}));return;
 }
 if(process.argv.includes('--verify-compact')){
  const id='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06',prefix='/_migration_compact_caixas/'+id;
  const manifest=await read(prefix),m=manifest?.fields||{},parts=Number(m.parts?.integerValue),expected=Number(m.count?.integerValue),baseCount=Number(m.baseCount?.integerValue),overlayCount=Number(m.overlayCount?.integerValue);
  if(m.digest?.stringValue!==id||m.status?.stringValue!=='preliminary_verified'||!Number.isSafeInteger(parts)||parts<1||parts>60||!Number.isSafeInteger(expected)||expected<1||baseCount+overlayCount!==expected)throw Error('compact_manifest_invalid');
  const ids=new Set(),codes=new Set();let count=0,baseRows=0,overlayRows=0,totalBytes=0,previousId;
  for(let i=0;i<parts;i++){
   const doc=await read(prefix+'-p'+i),f=doc?.fields||{},raw=f.payload?.stringValue,partCount=Number(f.count?.integerValue);
   if(typeof raw!=='string'||Buffer.byteLength(raw)>350000||Number(f.index?.integerValue)!==i||f.snapshot?.stringValue!==id||createHash('sha256').update(raw).digest('hex')!==f.checksum?.stringValue||!Number.isSafeInteger(partCount)||partCount<1||partCount>750)throw Error('compact_part_invalid');
   const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length!==partCount)throw Error('compact_part_count_invalid');
   totalBytes+=Buffer.byteLength(raw);
   for(const item of rows){const row=item?.row,code=typeof row?.caixa==='string'?row.caixa.trim().toUpperCase():'';
    if(!row||typeof row.id!=='string'||!row.id||!code||typeof row.pedido!=='string'||!row.pedido.trim()||!Number.isSafeInteger(row.itens)||row.itens<1||!['base','overlay'].includes(item.kind)||ids.has(row.id)||codes.has(code)||(previousId!==undefined&&previousId>=row.id)||(row.data_captacao!=null&&(typeof row.data_captacao!=='string'||!Number.isFinite(Date.parse(row.data_captacao)))))throw Error('compact_row_invalid');
    ids.add(row.id);codes.add(code);previousId=row.id;count++;if(item.kind==='base')baseRows++;else overlayRows++;
   }
  }
  if(count!==expected||baseRows!==baseCount||overlayRows!==overlayCount)throw Error('compact_total_invalid');
  console.log(JSON.stringify({project,database,requests,parts,count,baseRows,overlayRows,totalBytes,partChecksums:'verified',uniqueIdsAndBoxes:true,rootCommitment:'not_verified_missing_original_overlay_receipts',source:'preliminary_not_current',writes:0}));return;
 }
 if(process.argv.includes('--essential-counts')||process.argv.includes('--canonical-counts')){
  const collections=process.argv.includes('--canonical-counts')?['caixas_base','caixas_base_changes','_canonical_caixas_snapshots','_launch_snapshots','_worker_tasks']:['supervisores','separadores','lancamentos','tempos_ociosos','tempos_operacao','reinicios_produtividade','_sharepoint_outbox','_sharepoint_ack','config'];
  const counts={};
  for(const collectionId of collections){
   const data=await read(':runAggregationQuery',{method:'POST',body:JSON.stringify({structuredAggregationQuery:{structuredQuery:{from:[{collectionId}]},aggregations:[{alias:'n',count:{}}]}})});
   const raw=data?.find(x=>x.result?.aggregateFields?.n)?.result.aggregateFields.n.integerValue;
   if(typeof raw!=='string'||!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw Error('invalid_count');
   counts[collectionId]=Number(raw);
  }
  console.log(JSON.stringify({project,database,requests,counts,scope:'top_level_documents_only',writes:0}));return;
 }
 const collections=['_migration_caixas_stage','_migration_compact_caixas','_migration_operational_archive','_migration_receipts','supervisores','separadores','lancamentos','tempos_ociosos','tempos_operacao','reinicios_produtividade','_sharepoint_outbox','_sharepoint_ack','config'];
 const availability={};
 for(const name of collections){const result=await read('/'+name+'?pageSize=1&mask.fieldPaths=__name__');availability[name]=result?.documents?.length?'nonempty':'empty_or_missing';}
 const start=await read('/_migration_receipts/'+block),end=await read('/_migration_receipts/'+block+'-complete');
 let receipts={status:'missing',count:0};
 if(start&&end){
  const f=start.fields||{},e=end.fields||{},count=Number(f.count?.integerValue),checksum=f.checksum?.stringValue;
  if(!Number.isSafeInteger(count)||count<1||count>5000||!checksum||checksum!==e.checksum?.stringValue||Number(e.count?.integerValue)!==count||e.status?.stringValue!=='preliminary_only')throw Error('receipt_header_conflict');
  let total=0;for(let i=0;i<Math.ceil(count/249);i++){
   const result=await read('/_migration_receipts/'+block+'-'+i),f=result?.fields||{},expected=Math.min(249,count-i*249);
   if(f.block?.stringValue!==block||Number(f.count?.integerValue)!==expected||!f.checksum?.stringValue)throw Error('receipt_batch_conflict');total+=expected;
  }
  const aggregation=await read(':runAggregationQuery',{method:'POST',body:JSON.stringify({structuredAggregationQuery:{structuredQuery:{from:[{collectionId:'_migration_caixas_stage'}],where:{fieldFilter:{field:{fieldPath:'block'},op:'EQUAL',value:{stringValue:block}}}},aggregations:[{alias:'n',count:{}}]}})});
  const countDestination=Number(aggregation?.find(x=>x.result?.aggregateFields?.n)?.result.aggregateFields.n.integerValue);
  if(countDestination!==count||total!==count)throw Error('receipt_count_conflict');
  receipts={status:'verified_count_not_content',count,receiptDocuments:2+Math.ceil(count/249)};
 }
 const compactId='b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06';
 const archiveId='aa8d392efb613825dd6b8135bd8c60cd76607768ead5aa95b6218fc33bb74ab7';
 const compact=await read('/_migration_compact_caixas/'+compactId),archive=await read('/_migration_operational_archive/'+archiveId),authority=await read('/config/migration_authority_v1');
 const c=compact?.fields||{},a=archive?.fields||{};
 console.log(JSON.stringify({project,database,requests,availability,receipts,compact:compact?{status:c.status?.stringValue||'unknown',count:Number(c.count?.integerValue),parts:Number(c.parts?.integerValue),verifiedContent:false}:{status:'missing'},archive:archive?{status:a.status?.stringValue||'unknown',parts:Number(a.parts?.integerValue),verifiedContent:false}:{status:'missing'},authority:authority?'present_not_verified':'missing',consumption:'not_checked',writes:0}));
}
main().catch(error=>{const message=String(error?.message||'');console.error(/^[a-z_0-9]+$/.test(message)?message:'readonly_inventory_failed');process.exitCode=1;});
