// Preparação isolada: nenhuma dependência do servidor, nenhum acesso Firestore.
// Sem --capture, apenas exibe o plano; não abre conexão.
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeVerifiedRawSnapshot} from './cd-migration-raw-envelope.mjs';
import {createSnapshotProof} from './cd-migration-snapshot-proof.mjs';

export const strings = [
 'upstash:supervisores','upstash:separadores','upstash:tempos_ociosos',
 'upstash:tempos_operacao','upstash:config_tempos_operacao',
 'upstash:reinicios_produtividade','metricas:reinicios','upstash:metricas_controle',
 'upstash:last_sync','upstash:lancamentos:dirty:v1',
 'upstash:lancamentos:months:v1','upstash:lancamentos',
 'upstash:caixas_base','upstash:caixas_base:backup_latest',
 'caixas:importacao:pendentes:20261203'
];
export const hashes = [
 'base:caixas:v2','base:caixas:redis_primary:v1',
 'upstash:caixas_base:confirmed_changes:v1',
 'upstash:lancamentos:contingencia:v1',
 'upstash:recovery:unconfirmed-scans:v1','cd:produtividade:intervalos-excluidos:v1',
 'sharepoint:pedidos:outbox:v1','sharepoint:pedidos:ack:v1'
];
const CAP=500; // Teto por tentativa, não franquia reservada nem previsão de cobrança.
const MANIFEST='upstash:lancamentos:months:v1';
const digest = value => createHash('sha256').update(value).digest('hex');
const authorizedKey = key => typeof key==='string'&&(
 key.startsWith('upstash:')||key.startsWith('base:')||key.startsWith('caixas:')||
 key.startsWith('cd:')||key.startsWith('sharepoint:')||key.startsWith('operador:')||
 key.startsWith('metricas:')
) && (strings.includes(key)||hashes.includes(key)||/^upstash:lancamentos:month:(?:\d{4}-\d{2}|sem-data):[a-f0-9]{64}$/.test(key)||/^operador:(?:estado_atividade|last_bip):[A-Za-z0-9_-]{1,150}$/.test(key));
export function validateCaptureKey(key){if(!authorizedKey(key))throw Error('capture_key_out_of_scope');return key;}
export const MIGRATION_CAPTURE_MAX_HSCAN_PAGES=10000;
export function collectCaptureOperatorIds(strings,partitions){
 const ids=new Set();
 for(const [raw,isSeparatorList] of [[strings['upstash:separadores'],true],...Object.values(partitions).map(raw=>[raw,false])]){
  if(typeof raw!=='string')continue;
  const rows=JSON.parse(raw);if(!Array.isArray(rows))throw Error('Lista operacional inválida');
  for(const row of rows){const id=isSeparatorList?row?.id:row?.separador_id;if(typeof id==='string'&&/^[-A-Za-z0-9_]{1,150}$/.test(id))ids.add(id);}
 }
 return [...ids].sort();
}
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
 const expectedCommit=process.env.CD_MIGRATION_EXPECTED_COMMIT||'',out=process.env.CD_MIGRATION_ARCHIVE_OUTPUT||'';
 if(!/^[a-f0-9]{40}$/.test(expectedCommit)||!isAbsolute(out))throw Error('Versão e caminho absoluto novo são obrigatórios');
 const url=new URL(process.env.CD_MIGRATION_REST_URL||'');
 if(url.origin!=='https://sensible-drake-283529.upstash.io'||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Origem inesperada');
 const token=process.env.CD_MIGRATION_READ_ONLY_TOKEN;
 const password=process.env.CD_MIGRATION_ARCHIVE_PASSWORD;
 if(!token||!password||password.length<24)throw Error('Token somente leitura e senha do arquivo >=24 caracteres necessários');
 let calls=0;
 async function maintenance(){
  const response=await fetch('https://gestao-produtividade-cd.onrender.com/api/ready',{redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Manutenção não comprovada');
  const state=await response.json();
  if(state.status!=='ready'||state.redisPrimary!==true||state.maintenance!==true||state.commit!==expectedCommit)throw Error('Manutenção ou versão divergente');
 }
 async function read(...args){
  if(!['GET','HSCAN','HLEN','TYPE','HMGET'].includes(args[0]))throw Error('Comando fora da allowlist');
  if(typeof args[1]!=='string')throw Error('chave obrigatoria');
  validateCaptureKey(args[1]);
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
  await maintenance();
  for(const key of strings){
   const value=await read('GET',key);
   snapshot.strings[key]=value;
   if(value===null)snapshot.missing.push(key);
  }
  for(const part of parts(snapshot.strings[MANIFEST])){
   const raw=await read('GET',part.key);
   if(raw===null)throw Error('Partição declarada ausente');
   const rows=JSON.parse(raw);
   if(!Array.isArray(rows)||rows.length!==part.count||digest(raw)!==part.key.split(':').at(-1))throw Error('Partição divergente');
   snapshot.partitions[part.key]=raw;
  }
  for(const id of collectCaptureOperatorIds(snapshot.strings,snapshot.partitions)){
   for(const key of ['operador:estado_atividade:'+id,'operador:last_bip:'+id]){
    const raw=await read('GET',key);
    snapshot.strings[key]=raw;
    if(raw===null)snapshot.missing.push(key);
   }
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
   let cursor='0',pages=0;const fields=Object.create(null);
   do{
    if(++pages>MIGRATION_CAPTURE_MAX_HSCAN_PAGES)throw Error('capture_hscan_page_limit');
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
  for(const [key,value] of Object.entries(snapshot.strings))if(await read('GET',key)!==value)throw Error('Fonte mudou durante captura');
  for(const key of snapshot.missing)if(await read('TYPE',key)!=='none')throw Error('Fonte mudou durante captura');
  await maintenance();
  snapshot.finishedAt=new Date().toISOString();
  snapshot.requests=calls;
  snapshot.integrity=createSnapshotProof(snapshot);
  // A captura bruta não prova consistência global ou completude histórica.
  const saved=writeVerifiedRawSnapshot(out,snapshot,password);
  console.log(JSON.stringify({status:snapshot.status,requests:calls,missingCount:snapshot.missing.length,archive:out,sha256:digest(saved),snapshotRoot:snapshot.integrity.root,overlayReceipts:snapshot.integrity.source.overlayReceipts,readbackAuthenticated:true,sourceGloballyConsistent:false}));
 }catch(e){console.error('Captura abortada; requisições tentadas: '+calls);throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Falha de preparação. Nenhum erro remoto ou dado operacional será impresso.');process.exitCode=1;});
