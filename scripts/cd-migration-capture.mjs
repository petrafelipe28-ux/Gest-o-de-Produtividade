// Preparação isolada: nenhuma dependência do servidor, nenhum acesso Firestore.
// Sem --capture, apenas exibe o plano; não abre conexão.
import { createCipheriv, randomBytes, scryptSync, createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

const strings = [
 'upstash:supervisores','upstash:separadores','upstash:tempos_ociosos',
 'upstash:tempos_operacao','upstash:config_tempos_operacao',
 'upstash:reinicios_produtividade','metricas:reinicios','upstash:metricas_controle',
 'upstash:last_sync','upstash:lancamentos:dirty:v1',
 'upstash:lancamentos:months:v1','upstash:lancamentos',
 'upstash:caixas_base','upstash:caixas_base:backup_latest',
 'caixas:importacao:pendentes:20261203'
];
const hashes = [
 'base:caixas:v2','base:caixas:redis_primary:v1',
 'upstash:caixas_base:confirmed_changes:v1',
 'upstash:lancamentos:contingencia:v1',
 'upstash:recovery:unconfirmed-scans:v1','cd:produtividade:intervalos-excluidos:v1',
 'sharepoint:pedidos:outbox:v1','sharepoint:pedidos:ack:v1'
];
const CAP=250; // teto de requisições explícitas, não estimativa da fatura.
const MANIFEST='upstash:lancamentos:months:v1';
const digest = value => createHash('sha256').update(value).digest('hex');
function parts(raw) {
 if(raw===null)return [];
 const m=JSON.parse(raw);
 if(m.version!==1||!Array.isArray(m.parts))throw Error('Manifesto inválido');
 const seen=new Set();
 for(const p of m.parts){
  if(!/^(\d{4}-(0[1-9]|1[0-2])|sem-data)$/.test(p.month)||
     !new RegExp('^upstash:lancamentos:month:'+p.month+':[a-f0-9]{64}$').test(p.key)||
     !Number.isSafeInteger(p.count)||p.count<0||seen.has(p.month))throw Error('Partição inválida');
  seen.add(p.month);
 }
 return m.parts;
}
async function main() {
 if(!process.argv.includes('--capture')){
  console.log(JSON.stringify({mode:'offline-plan',source:'CD Produtividade',destination:'cd-produtividade/(default)',strings,hashes,requestCap:CAP,firestoreReads:0,firestoreWrites:0},null,2));return;
 }
 if(process.env.CD_MIGRATION_PAUSED!=='yes')throw Error('Exige janela operacional pausada e confirmada');
 const url=new URL(process.env.CD_MIGRATION_REST_URL||'');
 if(url.origin!=='https://sensible-drake-283529.upstash.io'||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Origem inesperada');
 const token=process.env.CD_MIGRATION_READ_ONLY_TOKEN;
 const password=process.env.CD_MIGRATION_ARCHIVE_PASSWORD;
 if(!token||!password||password.length<24)throw Error('Token somente leitura e senha do arquivo >=24 caracteres necessários');
 let calls=0;
 async function read(...args){
  if(!['GET','HSCAN','HLEN','TYPE','HMGET'].includes(args[0]))throw Error('Comando fora da allowlist');
  if(calls>=CAP)throw Error('Teto de captura atingido; não repetir automaticamente');
  calls++;
  const response=await fetch(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Falha REST HTTP '+response.status);
  const body=await response.json();
  if(body.error||!Object.hasOwn(body,'result'))throw Error('Resposta Redis inválida');
  return body.result;
 }
 const snapshot={version:1,startedAt:new Date().toISOString(),strings:{},hashes:{},partitions:{},missing:[],status:'raw-unreconciled'};
 try {
  for(const key of strings){
   const type=await read('TYPE',key);
   if(type==='none'){snapshot.strings[key]=null;snapshot.missing.push(key);continue;}
   if(type!=='string')throw Error('Tipo inesperado: '+key);
   const value=await read('GET',key);
   snapshot.strings[key]=value;
   if(value===null)snapshot.missing.push(key);
  }
  for(const part of parts(snapshot.strings[MANIFEST])){
   const raw=await read('GET',part.key);
   if(raw===null){snapshot.missing.push(part.key);continue;}
   const rows=JSON.parse(raw);
   if(!Array.isArray(rows)||rows.length!==part.count||digest(raw)!==part.key.split(':').at(-1))throw Error('Partição divergente');
   snapshot.partitions[part.key]=raw;
  }
  const revisions = new Map();
  for(const key of hashes){
   const type=await read('TYPE',key);
   if(type==='none'){snapshot.missing.push(key);continue;}
   if(type!=='hash')throw Error('Tipo inesperado: '+key);
   const revisionFields=['__revision','__count','__source_revision','__receipts'];
   const before=await read('HMGET',key,...revisionFields);
   revisions.set(key,before);
   const count=Number(await read('HLEN',key));
   let cursor='0';const fields=Object.create(null);
   do{
    const page=await read('HSCAN',key,cursor,'COUNT',key==='base:caixas:v2'?1024:512);
    if(!Array.isArray(page)||!Array.isArray(page[1])||page[1].length%2)throw Error('Página inválida');
    cursor=String(page[0]);
    for(let i=0;i<page[1].length;i+=2){
     const field=page[1][i],value=page[1][i+1];
     if(Object.hasOwn(fields,field)&&fields[field]!==value)throw Error('Hash modificado durante captura');
     fields[field]=value;
    }
   }while(cursor!=='0');
   if(Object.keys(fields).length!==count||Number(await read('HLEN',key))!==count)throw Error('Hash mudou durante captura');
   if(JSON.stringify(await read('HMGET',key,...revisionFields))!==JSON.stringify(before))throw Error('Revisão mudou durante captura');
   snapshot.hashes[key]=fields;
  }
  for(const [key,before] of revisions){
   if(JSON.stringify(await read('HMGET',key,'__revision','__count','__source_revision','__receipts'))!==JSON.stringify(before))throw Error('Revisão final mudou');
  }
  if(await read('GET',MANIFEST)!==snapshot.strings[MANIFEST])throw Error('Manifesto mudou durante captura');
  snapshot.finishedAt=new Date().toISOString();
  snapshot.requests=calls;
  // A captura bruta não prova consistência global ou completude histórica.
  const salt=randomBytes(16),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(snapshot),'utf8'),cipher.final()]);
  const out=resolve(tmpdir(),'cd-migration-'+randomBytes(12).toString('hex')+'.enc');
  writeFileSync(out,JSON.stringify({format:'cd-raw-v1',salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:encrypted.toString('base64')}),{flag:'wx',mode:0o600});
  console.log(JSON.stringify({status:snapshot.status,requests:calls,missingCount:snapshot.missing.length,archive:out,sha256:digest(encrypted)}));
 }catch(e){console.error('Captura abortada; requisições tentadas: '+calls);throw e;}
}
main().catch(()=>{console.error('Falha de preparação. Nenhum erro remoto ou dado operacional será impresso.');process.exitCode=1;});
