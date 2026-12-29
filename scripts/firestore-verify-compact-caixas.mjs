#!/usr/bin/env node
/** Cloud Shell: independent READ-ONLY integrity check of the preliminary
 * 42k-box compact archive. Does not promote boxes or touch SharePoint. */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const project='cd-produtividade';
const root='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
const sha=value=>createHash('sha256').update(value).digest('hex');
let reads=0;
async function get(path){
 reads++;
 const res=await fetch(root+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(45000)});
 if(!res.ok)throw Error('FIRESTORE_READ_FAILED_'+res.status);
 return res.json();
}
function field(doc,name,type){
 const value=doc.fields?.[name]?.[type];
 if(value===undefined||value===null)throw Error('INVALID_FIELD_'+name);
 return value;
}
function manifestOf(doc){
 const integer=name=>Number(field(doc,name,'integerValue'));
 const string=name=>field(doc,name,'stringValue');
 return {digest:string('digest'),status:string('status'),source:string('source'),
  count:integer('count'),parts:integer('parts'),baseCount:integer('baseCount'),
  overlayCount:integer('overlayCount'),baseRevision:string('baseRevision'),
  overlayRevision:string('overlayRevision')};
}
let cursor='',candidates=[];
do{
 const q=new URLSearchParams({pageSize:'100'});
 if(cursor)q.set('pageToken',cursor);
 const res=await get('/_migration_compact_caixas?'+q);
 for(const doc of res.documents||[]){
  if(doc.fields?.status?.stringValue==='preliminary_verified'){
   const m=manifestOf(doc);
   if(doc.name.endsWith('/'+m.digest))candidates.push(m);
  }
 }
 cursor=res.nextPageToken||'';
}while(cursor);
if(candidates.length!==1)throw Error('EXPECTED_ONE_PRELIMINARY_MANIFEST_FOUND_'+candidates.length);
const m=candidates[0];
if(m.status!=='preliminary_verified'||m.source!=='redis_durable_plus_additive_overlay'||
 !/^[a-f0-9]{64}$/.test(m.digest)||m.parts<1||m.parts>180||
 !Number.isSafeInteger(m.count)||m.count<1||m.count>500000||
 m.baseCount+m.overlayCount!==m.count)throw Error('MANIFEST_INVALID');
let ids=new Set(),codes=new Set(),lastId='',base=0,overlay=0,bytes=0,proofs=[];
for(let i=0;i<m.parts;i++){
 const doc=await get('/_migration_compact_caixas/'+m.digest+'-p'+i);
 const payload=field(doc,'payload','stringValue');
 const checksum=field(doc,'checksum','stringValue');
 const count=Number(field(doc,'count','integerValue'));
 const index=Number(field(doc,'index','integerValue'));
 const snapshot=field(doc,'snapshot','stringValue');
 const size=Buffer.byteLength(payload);
 if(index!==i||snapshot!==m.digest||size>350000||count<1||count>750||sha(payload)!==checksum)
  throw Error('PART_INTEGRITY_FAILURE_'+i);
 bytes+=size;if(bytes>64000000)throw Error('ARCHIVE_TOO_LARGE');
 const items=JSON.parse(payload);
 if(!Array.isArray(items)||items.length!==count)throw Error('PART_COUNT_FAILURE_'+i);
 for(const item of items){
  const row=item?.row;
  const id=row?.id,code=row?.caixa?.trim().toUpperCase();
  if(!['base','overlay'].includes(item?.kind)||typeof id!=='string'||!id||
   typeof code!=='string'||!code||typeof row.pedido!=='string'||!row.pedido.trim()||
   !Number.isSafeInteger(row.itens)||row.itens<1||
   (row.data_captacao!=null&&(typeof row.data_captacao!=='string'||!Number.isFinite(Date.parse(row.data_captacao))))||
   ids.has(id)||codes.has(code)||(lastId&&lastId>=id))throw Error('INVALID_OR_DUPLICATE_BOX_PART_'+i);
  ids.add(id);codes.add(code);lastId=id;
  if(item.kind==='base')base++;else overlay++;
 }
 proofs.push([count,checksum]);
}
if(ids.size!==m.count||base!==m.baseCount||overlay!==m.overlayCount)
 throw Error('ARCHIVE_TOTALS_MISMATCH');
let matchingReceipts=[];
for(let receipts=0;receipts<=100000;receipts++){
 const digest=sha(JSON.stringify({base:[m.baseRevision,String(m.baseCount)],
  overlay:[m.overlayRevision,String(m.overlayCount),m.baseRevision,String(receipts)],parts:proofs}));
 if(digest===m.digest)matchingReceipts.push(receipts);
}
if(matchingReceipts.length!==1)throw Error('ROOT_PROOF_MISMATCH_OR_RECEIPTS_OUT_OF_RANGE');
console.log(JSON.stringify({project,mode:'READ_ONLY',result:'PRELIMINARY_ARCHIVE_INTEGRITY_VERIFIED',
 boxes:ids.size,parts:m.parts,base,overlay,rootDigest:m.digest,
 overlayReceipts:matchingReceipts[0],bytes,reads,authorityReady:false,
 operationalPromoted:false,sharepointChanged:false,
 warning:'Integrity does not prove no newer changes or deletions after capture.'},null,2));
