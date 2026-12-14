// Import a bounded, reconciled subset of the verified operational archive.
import {createHash,createDecipheriv,scryptSync} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {plan} from './cd-migration-batch-plan.mjs';
const project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2',root='projects/'+project+'/databases/(default)/documents',api='https://firestore.googleapis.com/v1/'+root;
const archive='aa8d392efb613825dd6b8135bd8c60cd76607768ead5aa95b6218fc33bb74ab7',hash=s=>createHash('sha256').update(s).digest('hex');
const core=r=>JSON.stringify([r.id,r.caixa,r.pedido,r.separador_id,r.data,r.itens,!!r.pedidoPendente]);
const month=r=>String(r.data||'').slice(0,7);
// Correction IDs alone prove reassignment of the operator, not a quantity or date change.
// For other changes require the exact audited prior state.
const authorizedCorrection=(old,next,receipt)=>{
 const originals=[...(receipt.firebaseCorrection?.originals||[]),...(receipt.provisionalCompletion?.originals||[]),...(receipt.pickingCompletions||[]).flatMap(s=>s.originals||[])];
 if(originals.some(o=>core(o)===core(old)))return true;
 return !!receipt.correctedIds?.includes(next.id)&&old.caixa===next.caixa&&old.pedido===next.pedido&&old.data===next.data&&old.itens===next.itens&&!!old.pedidoPendente===!!next.pedidoPendente;
};
const aliasesFor=value=>{
 const raw=String(value||'').trim().toUpperCase(),clean=raw.replace(/[\x00-\x1F\x7F]/g,'').trim();
 if(!clean||clean==='PED-000'||clean==='PED-')return [];
 const stripped=clean.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i,''),digits=stripped.replace(/\D/g,'');
 return [...new Set(['raw:'+raw,'clean:'+clean,...(stripped?['prefix:'+stripped]:[]),...(digits?['digits:'+digits.replace(/^0+/,'')]:[])])];
};
function reconcile(snapshot){
 if(snapshot.format!=='operational-preliminary-v1'||snapshot.issues.length||snapshot.summary.changed.length||snapshot.strings['upstash:lancamentos:dirty:v1'])throw Error('source_not_stable');
 const m=JSON.parse(snapshot.strings['upstash:lancamentos:months:v1']),rows=new Map(),blocked=new Set(),removed=new Set(),journalIds=new Set();
 if(m.version!==1||!Array.isArray(m.parts))throw Error('manifest_invalid');
 for(const p of m.parts){const raw=snapshot.partitions[p.key];if(typeof raw!=='string'||hash(raw)!==p.key.split(':').at(-1))throw Error('month_missing_or_invalid');const data=JSON.parse(raw);if(data.length!==p.count)throw Error('month_count_invalid');for(const r of data){if(!r.id||month(r)!==p.month||rows.has(r.id))throw Error('month_duplicate_or_invalid');rows.set(r.id,r);}}
 const historical=rows.size,journal=snapshot.hashes['upstash:lancamentos:contingencia:v1'];
 if(!journal?.revisionPresent||JSON.stringify(journal.pre)!==JSON.stringify(journal.post)||journal.countBefore!==journal.entries.length||journal.countAfter!==journal.entries.length)throw Error('journal_not_verified');
 const receipts=journal.entries.filter(([f])=>f.startsWith('r:')).map(([f,raw])=>({id:f.slice(2),r:JSON.parse(raw)}));
 for(const {r} of receipts)for(const x of r.removedRows||[])removed.add(x.id);
 for(const {r} of receipts)for(const x of r.rows){
  if(!x.id||!x.caixa||!x.separador_id||!Number.isFinite(Date.parse(x.data)))throw Error('journal_row_invalid');
  if(journalIds.has(x.id)){blocked.add(x.id);continue;}journalIds.add(x.id);
  if(removed.has(x.id)){blocked.add(x.id);continue;}
  const old=rows.get(x.id);
  if(old&&core(old)!==core(x)){
   if(!authorizedCorrection(old,x,r)){blocked.add(x.id);continue;}
  }
  rows.set(x.id,x);
 }
 for(const id of removed)rows.delete(id);
 const aliases=new Map();
 for(const r of rows.values()){
  for(const v of new Set([...aliasesFor(r.caixa),...aliasesFor(r.pedido)])){const other=aliases.get(v);if(other&&other!==r.id){blocked.add(other);blocked.add(r.id);}else aliases.set(v,r.id);}
 }
 let provisional=0,invalid=0;
 const confirmed=[];
 for(const r of rows.values()){
  if(r.pedidoPendente){provisional++;continue;}
  if(!r.id||!r.caixa||!r.pedido||!r.separador_id||!Number.isSafeInteger(r.itens)||r.itens<1||!Number.isFinite(Date.parse(r.data))){invalid++;continue;}
  if(!blocked.has(r.id))confirmed.push(r);
 }
 confirmed.sort((a,b)=>Date.parse(b.data)-Date.parse(a.data)||(a.id<b.id?-1:a.id>b.id?1:0));
 const records=[];
 for(const col of ['supervisores','separadores']){
  const items=JSON.parse(snapshot.strings['upstash:'+col]);
  if(!Array.isArray(items)||!items.length)throw Error('cadastros_missing');
  for(const r of items){if(!r.id||(col==='supervisores'?typeof r.email!=='string'||typeof r.name!=='string':typeof r.nome!=='string'||typeof r.ativo!=='boolean'))throw Error('cadastro_invalid');records.push({collection:col,id:r.id,data:r});}
 }
 const cadastroCount=records.length;
 for(const r of confirmed.slice(0,3500))records.push({collection:'lancamentos',id:r.id,data:r});
 return {records,summary:{historical,journalRows:journalIds.size,removed:removed.size,conflictIds:blocked.size,provisional,invalid,eligibleConfirmed:confirmed.length,cadastros:cadastroCount,selectedLaunches:records.length-cadastroCount,remainingConfirmed:Math.max(0,confirmed.length-3500)}};
}
async function main(){
 if(process.argv.includes('--self-test')){
  const row={id:'id1',caixa:'A',pedido:'P',separador_id:'sep',data:'2026-12-01T00:00:00Z',itens:1};
  const raw=JSON.stringify([row]),key='upstash:lancamentos:month:2026-12:'+hash(raw);
  const s={format:'operational-preliminary-v1',issues:[],summary:{changed:[]},strings:{'upstash:lancamentos:months:v1':JSON.stringify({version:1,parts:[{key,count:1,month:'2026-12'}]}),'upstash:supervisores':JSON.stringify([{id:'s',name:'S',email:'synthetic@example.invalid'}]),'upstash:separadores':JSON.stringify([{id:'sep',nome:'S',ativo:true}])},partitions:{[key]:raw},hashes:{'upstash:lancamentos:contingencia:v1':{pre:['1',null],post:['1',null],revisionPresent:true,countBefore:1,countAfter:1,entries:[['r:fixture',JSON.stringify({rows:[],removedRows:[row]})]]}}};
  const a=reconcile(s);assert.equal(a.summary.removed,1);assert.equal(a.summary.selectedLaunches,0);assert.equal(a.records.length,2);
  s.hashes['upstash:lancamentos:contingencia:v1'].entries=[['r:fixture',JSON.stringify({rows:[{...row,itens:2}]})]];assert.equal(reconcile(s).summary.conflictIds,1);
  s.hashes['upstash:lancamentos:contingencia:v1'].entries=[['r:fixture',JSON.stringify({rows:[{...row,itens:2}],correctedIds:['id1']})]];assert.equal(reconcile(s).summary.conflictIds,1);
  s.hashes['upstash:lancamentos:contingencia:v1'].entries=[['r:fixture',JSON.stringify({rows:[{...row,separador_id:'other'}],correctedIds:['id1']})]];assert.equal(reconcile(s).summary.selectedLaunches,1);
  assert.equal(authorizedCorrection(row,{...row,itens:2},{firebaseCorrection:{originals:[row]}}),true);
  assert(aliasesFor('CX-000123').some(a=>aliasesFor('123').includes(a)));
  assert.deepEqual(aliasesFor('PED-000'),[]);
  assert.equal(authorizedCorrection(row,{...row,data:'2026-12-02T00:00:00Z'},{correctedIds:['id1']}),false);
  console.log('Synthetic tombstone, conflict and audited correction checks passed.');return;
 }
 const e=process.env;if(!process.argv.includes('--import')||e.CD_MIGRATION_CAPTURE_AUTHORIZED!=='yes')throw Error('authorization_required');
 if(!e.CD_MIGRATION_ARCHIVE_PASSWORD||!e.CD_MIGRATION_FIREBASE_API_KEY||!e.CD_MIGRATION_FIREBASE_EMAIL||!e.CD_MIGRATION_FIREBASE_PASSWORD)throw Error('credentials_missing');
 const req=(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(30000)});
 const auth=await req('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(e.CD_MIGRATION_FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e.CD_MIGRATION_FIREBASE_EMAIL,password:e.CD_MIGRATION_FIREBASE_PASSWORD,returnSecureToken:true})});
 if(!auth.ok)throw Error('auth_failed');const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));if(a.localId!==uid||claims.sub!==uid||claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project)throw Error('identity_mismatch');
 const headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'};let gets=0,writes=0;
 async function get(name,optional=false){gets++;const r=await req('https://firestore.googleapis.com/v1/'+name,{headers});if(optional&&r.status===404)return null;if(!r.ok)throw Error('get_http_'+r.status);return (await r.json()).fields;}
 const prefix=root+'/_migration_operational_archive/'+archive,meta=await get(prefix),n=Number(meta.parts?.integerValue);
 if(meta.digest?.stringValue!==archive||meta.status?.stringValue!=='preliminary_not_canonical'||!Number.isSafeInteger(n)||n<1||n>180)throw Error('archive_manifest_invalid');
 const parts=[];for(let i=0;i<n;i++){const p=await get(prefix+'-p'+i),s=p.payload?.stringValue;if(typeof s!=='string'||hash(s)!==p.checksum?.stringValue)throw Error('archive_part_invalid');parts.push(s);}
 const payload=parts.join('');if(hash(payload)!==archive)throw Error('archive_digest_invalid');
 const d=createDecipheriv('aes-256-gcm',scryptSync(e.CD_MIGRATION_ARCHIVE_PASSWORD,Buffer.from(meta.salt.stringValue,'hex'),32),Buffer.from(meta.iv.stringValue,'hex'));d.setAuthTag(Buffer.from(meta.tag.stringValue,'hex'));
 const snapshot=JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(payload,'base64')),d.final()])));
 const {records,summary}=reconcile(snapshot);console.log(JSON.stringify({status:'reconciliation_report',...summary}));
 const p=plan(records);if(p.totalWrites>3600)throw Error('write_cap');
 // Fixed archive and plan hash make receipts deterministic; no overwrite of pre-existing records.
 for(const b of p.batches){
  const receipt=b.body.writes.at(-1).update,old=await get(receipt.name,true);
  if(old){if(old.checksum?.stringValue!==b.checksum||Number(old.count?.integerValue)!==b.documents)throw Error('receipt_conflict');continue;}
  if(writes+b.chargedWrites>3600)throw Error('write_cap');
  const r=await req(api+':commit',{method:'POST',headers,body:JSON.stringify(b.body)});if(!r.ok)throw Error('commit_http_'+r.status);if((await r.json()).writeResults?.length!==b.chargedWrites)throw Error('commit_uncertain');writes+=b.chargedWrites;
 }
 let confirmed=0;for(const b of p.batches){const receipt=b.body.writes.at(-1).update,old=await get(receipt.name);if(old.checksum?.stringValue!==b.checksum||Number(old.count?.integerValue)!==b.documents)throw Error('receipt_verify_failed');confirmed+=b.documents;}
 console.log(JSON.stringify({status:'canonical_subset_verified_by_receipts',documents:confirmed,summary,firestoreWrites:writes,firestoreGets:gets,redisCommands:0,productionActivated:false,planId:p.planId}));
}
main().catch(e=>{const m=String(e?.message||'');console.error(/^[a-z_]+(?:\d+)?$/.test(m)?m:'import_failed');process.exitCode=1;});
