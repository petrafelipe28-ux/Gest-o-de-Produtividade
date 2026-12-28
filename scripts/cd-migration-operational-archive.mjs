// Read-only operational archive while service is live. NOT a canonical import.
// No credentials/session keys, no raw data in logs or artifacts.
import {createHash,createCipheriv,createDecipheriv,randomBytes,scryptSync} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2',root='projects/'+project+'/databases/(default)/documents',api='https://firestore.googleapis.com/v1/'+root;
const source='https://sensible-drake-283529.upstash.io',sha=x=>createHash('sha256').update(x).digest('hex');
const strings=['upstash:supervisores','upstash:separadores','upstash:tempos_ociosos','upstash:tempos_operacao','upstash:config_tempos_operacao','upstash:reinicios_produtividade','upstash:metricas_controle','upstash:last_sync','upstash:lancamentos:dirty:v1','upstash:lancamentos:months:v1','upstash:lancamentos','caixas:importacao:pendentes:20261203'];
const hashes=['upstash:lancamentos:contingencia:v1','upstash:caixas_base:confirmed_changes:v1','upstash:recovery:unconfirmed-scans:v1','cd:produtividade:intervalos-excluidos:v1','sharepoint:pedidos:outbox:v1','sharepoint:pedidos:ack:v1'];
const manifestKey='upstash:lancamentos:months:v1';
export function encrypt(raw,password){
 const salt=randomBytes(16),iv=randomBytes(12),key=scryptSync(password,salt,32),cipher=createCipheriv('aes-256-gcm',key,iv);
 const bytes=Buffer.concat([cipher.update(gzipSync(raw)),cipher.final()]);
 return {salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),payload:bytes.toString('base64')};
}
function decrypt(a,password){
 const d=createDecipheriv('aes-256-gcm',scryptSync(password,Buffer.from(a.salt,'hex'),32),Buffer.from(a.iv,'hex'));d.setAuthTag(Buffer.from(a.tag,'hex'));return gunzipSync(Buffer.concat([d.update(Buffer.from(a.payload,'base64')),d.final()]));
}
async function main(){
 if(process.argv.includes('--self-test')){
  const raw=Buffer.from(JSON.stringify({fixture:'synthetic'})),p='synthetic-only-password-123456',a=encrypt(raw,p);assert.deepEqual(decrypt(a,p),raw);assert.throws(()=>decrypt(a,p+'wrong'));console.log('Archive encryption synthetic test passed.');return;
 }
 const e=process.env;if(!process.argv.includes('--archive')||e.CD_MIGRATION_CAPTURE_AUTHORIZED!=='yes')throw Error('authorization_required');
 const token=e.CD_MIGRATION_READ_ONLY_TOKEN,password=e.CD_MIGRATION_ARCHIVE_PASSWORD;
 if(!token||!password||password.length<24||!e.CD_MIGRATION_FIREBASE_API_KEY||!e.CD_MIGRATION_FIREBASE_EMAIL||!e.CD_MIGRATION_FIREBASE_PASSWORD)throw Error('credentials_required');
 const req=(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(30000)});
 let calls=0,writes=0,gets=0;
 const read=async(...cmd)=>{if(++calls>250)throw Error('redis_cap');if(!['GET','TYPE','HSCAN','HLEN','HMGET'].includes(cmd[0]))throw Error('command_denied');const r=await req(source,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(cmd)});if(!r.ok)throw Error('redis_http_'+r.status);const b=await r.json();if(b.error||!Object.hasOwn(b,'result'))throw Error('redis_error');return b.result;};
 const snap={format:'operational-preliminary-v1',started:new Date().toISOString(),strings:{},hashes:{},partitions:{},issues:[]},summary={arrays:{},hashFields:{},months:[],missing:[],changed:[]};
 for(const k of strings){
  const t=await read('TYPE',k);if(t==='none'){summary.missing.push(k);continue;}if(t!=='string'){snap.issues.push(k+':unexpected_type');continue;}
  const raw=await read('GET',k);if(raw===null){summary.missing.push(k);continue;}snap.strings[k]=raw;
  try{const a=JSON.parse(raw);if(Array.isArray(a))summary.arrays[k]=a.length;}catch{}
 }
 if(snap.strings[manifestKey]){
  const m=JSON.parse(snap.strings[manifestKey]);if(m.version!==1||!Array.isArray(m.parts))throw Error('manifest_invalid');
  for(const p of m.parts){if(!/^(\d{4}-(0[1-9]|1[0-2])|sem-data)$/.test(p.month)||!new RegExp('^upstash:lancamentos:month:'+p.month+':[a-f0-9]{64}$').test(p.key)||!Number.isSafeInteger(p.count)||p.count<0)throw Error('partition_invalid');const raw=await read('GET',p.key);let status='missing';if(raw!==null){const rows=JSON.parse(raw);status=Array.isArray(rows)&&rows.length===p.count&&sha(raw)===p.key.split(':').at(-1)?'verified':'invalid';snap.partitions[p.key]=raw;}summary.months.push({month:p.month,count:p.count,status});}
 }
 for(const k of hashes){
  const t=await read('TYPE',k);if(t==='none'){summary.missing.push(k);continue;}if(t!=='hash'){snap.issues.push(k+':unexpected_type');continue;}
  const pre=await read('HMGET',k,'__revision','__count'),n=Number(await read('HLEN',k)),entries=new Map();let cursor='0',changed=false;
  do{const p=await read('HSCAN',k,cursor,'COUNT','1024');if(!Array.isArray(p)||!Array.isArray(p[1])||p[1].length%2||!/^\d+$/.test(String(p[0])))throw Error('scan_invalid');cursor=String(p[0]);for(let i=0;i<p[1].length;i+=2){const field=p[1][i],raw=p[1][i+1];if(entries.has(field)&&entries.get(field)!==raw)changed=true;entries.set(field,raw);}}while(cursor!=='0');
  const post=await read('HMGET',k,'__revision','__count'),after=Number(await read('HLEN',k));
  if(changed||n!==after||n!==entries.size||JSON.stringify(pre)!==JSON.stringify(post))summary.changed.push(k);
  snap.hashes[k]={entries:[...entries],pre,post,countBefore:n,countAfter:after,revisionPresent:!!pre[0]};summary.hashFields[k]=entries.size;
  if(k===hashes[0]){let receipts=0,rows=0,tempos=0,removed=0,corrected=0;for(const [field,raw] of entries){if(!field.startsWith('r:'))continue;const r=JSON.parse(raw);if(!Array.isArray(r.rows)||!Array.isArray(r.tempos)||typeof r.fingerprint!=='string')throw Error('receipt_invalid');receipts++;rows+=r.rows.length;tempos+=r.tempos.length;removed+=(r.removedRows||[]).length;if(r.correctedIds?.length||r.pickingCompletions?.length||r.provisionalCompletion||r.provisionalRemoval||r.firebaseCorrection)corrected++;}summary.journal={receipts,rows,tempos,removed,corrected};}
 }
 // Check the strings again after the scan. This is still not a global transaction.
 for(const [k,raw] of Object.entries(snap.strings)){if(await read('GET',k)!==raw)summary.changed.push(k);}
 snap.finished=new Date().toISOString();snap.summary=summary;
 const raw=Buffer.from(JSON.stringify(snap));if(raw.length>80_000_000)throw Error('archive_size_cap');
 const enc=encrypt(raw,password),digest=sha(enc.payload),chunks=enc.payload.match(/.{1,300000}/g)||[];if(!chunks.length||chunks.length>180)throw Error('part_cap');
 const auth=await req('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(e.CD_MIGRATION_FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:e.CD_MIGRATION_FIREBASE_EMAIL,password:e.CD_MIGRATION_FIREBASE_PASSWORD,returnSecureToken:true})});
 if(!auth.ok)throw Error('auth_failed');const a=await auth.json(),claims=JSON.parse(Buffer.from(a.idToken.split('.')[1],'base64url'));if(a.localId!==uid||claims.sub!==uid||claims.aud!==project||claims.iss!=='https://securetoken.google.com/'+project)throw Error('identity_mismatch');
 const headers={Authorization:'Bearer '+a.idToken,'Content-Type':'application/json'},str=s=>({stringValue:s}),num=n=>({integerValue:String(n)}),prefix=root+'/_migration_operational_archive/'+digest;
 async function put(name,fields){if(++writes>181)throw Error('write_cap');const r=await req(api+':commit',{method:'POST',headers,body:JSON.stringify({writes:[{update:{name,fields},currentDocument:{exists:false}}]})});if(!r.ok)throw Error('commit_http_'+r.status);if((await r.json()).writeResults?.length!==1)throw Error('commit_uncertain');}
 async function get(name){gets++;const r=await req('https://firestore.googleapis.com/v1/'+name,{headers});if(!r.ok)throw Error('get_http_'+r.status);return (await r.json()).fields;}
 for(let i=0;i<chunks.length;i++)await put(prefix+'-p'+i,{payload:str(chunks[i]),checksum:str(sha(chunks[i])),index:num(i)});
 const restored=[];for(let i=0;i<chunks.length;i++){const p=await get(prefix+'-p'+i),v=p.payload?.stringValue;if(typeof v!=='string'||sha(v)!==p.checksum?.stringValue||v!==chunks[i])throw Error('part_verify_failed');restored.push(v);}
 if(!decrypt({...enc,payload:restored.join('')},password).equals(raw))throw Error('decrypt_verify_failed');
 await put(prefix,{format:str(snap.format),status:str('preliminary_not_canonical'),digest:str(digest),salt:str(enc.salt),iv:str(enc.iv),tag:str(enc.tag),parts:num(chunks.length),capturedAt:str(snap.finished)});
 console.log(JSON.stringify({status:'encrypted_archive_verified',summary,issues:snap.issues,parts:chunks.length,manifest:digest,redisCommands:calls,firestoreWrites:writes,firestoreGets:gets,productionActivated:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{const m=String(e?.message||'');console.error(/^[a-z_]+(?:\d+)?$/.test(m)?m:'archive_failed');process.exitCode=1;});
