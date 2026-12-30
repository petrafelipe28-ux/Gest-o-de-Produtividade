// Read-only, in-memory audit. Return counts only; never return source records.
import {createDecipheriv,createHash,scryptSync} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {reconcile,requireImportable,stable} from './cd-migration-reconcile.mjs';

export function auditEncryptedArchive({payload,salt,iv,tag,digest},password,operational=null){
 if(typeof password!=='string'||password.length<24||typeof payload!=='string'||payload.length>120_000_000||!/^[a-f0-9]{32}$/.test(salt||'')||!/^[a-f0-9]{24}$/.test(iv||'')||!/^[a-f0-9]{32}$/.test(tag||'')||!/^[a-f0-9]{64}$/.test(digest||'')||createHash('sha256').update(payload).digest('hex')!==digest)throw Error('archive_metadata_invalid');
 let compressed;
 try{const cipher=createDecipheriv('aes-256-gcm',scryptSync(password,Buffer.from(salt,'hex'),32),Buffer.from(iv,'hex'));cipher.setAuthTag(Buffer.from(tag,'hex'));compressed=Buffer.concat([cipher.update(Buffer.from(payload,'base64')),cipher.final()]);}
 catch{throw Error('archive_authentication_failed');}
 let raw;try{raw=gunzipSync(compressed,{maxOutputLength:80_000_000});}catch{throw Error('archive_compression_invalid');}
 let snapshot;try{snapshot=JSON.parse(raw.toString('utf8'));}catch{throw Error('archive_json_invalid');}
 const state={},counts={};
 const countArray=(label,key)=>{const raw=snapshot.strings?.[key];if(raw==null){state[label]='absent';counts[label]=null;return;}try{const value=JSON.parse(raw);if(!Array.isArray(value))throw Error();state[label]='present_array';counts[label]=value.length;}catch{state[label]='invalid';counts[label]=null;}};
 const countHash=(label,key)=>{const h=snapshot.hashes?.[key];if(h==null){state[label]='absent';counts[label]=null;return;}if(!Array.isArray(h.entries)){state[label]='invalid';counts[label]=null;return;}state[label]='present_hash';counts[label]=h.entries.length;};
 for(const [label,key] of Object.entries({supervisores:'upstash:supervisores',separadores:'upstash:separadores',temposOciosos:'upstash:tempos_ociosos',temposOperacao:'upstash:tempos_operacao',reinicios:'upstash:reinicios_produtividade',lancamentosCache:'upstash:lancamentos',caixasPendentes:'caixas:importacao:pendentes:20261203'}))countArray(label,key);
 for(const [label,key] of Object.entries({outbox:'sharepoint:pedidos:outbox:v1',acks:'sharepoint:pedidos:ack:v1',exclusoes:'cd:produtividade:intervalos-excluidos:v1',journal:'upstash:lancamentos:contingencia:v1',bipsPendentes:'upstash:recovery:unconfirmed-scans:v1',alteracoesCaixas:'upstash:caixas_base:confirmed_changes:v1'}))countHash(label,key);
 for(const [label,key] of Object.entries({manifestoLancamentos:'upstash:lancamentos:months:v1',configTempos:'upstash:config_tempos_operacao'}))state[label]=snapshot.strings?.[key]==null?'absent':'present_not_individually_validated';
 let operationalComparison=null;
 let reconciliation=null,importable=false,reconciliationError=null;
 try{
  const result=reconcile(snapshot);reconciliation=result.summary;requireImportable(result);importable=true;
  if(operational!==null){
   // Never report account identifiers, hashes or password material. An omitted
   // collection is a hard mismatch, not evidence that it is empty.
   const required=['supervisores','separadores','lancamentos','tempos_operacao','tempos_ociosos','reinicios_produtividade'];
   const mismatched=[];
   for(const name of required){
    const expected=result.records.filter(row=>row.collection===name).map(row=>row.data);
    const actual=operational?.[name];
    if(!Array.isArray(actual)||actual.some(row=>!row||typeof row.id!=='string')||
       new Set(actual.map(row=>row.id)).size!==actual.length||
       stable([...expected].sort((a,b)=>a.id.localeCompare(b.id)))!==stable([...actual].sort((a,b)=>a.id.localeCompare(b.id))))
     mismatched.push(name);
   }
   operationalComparison={checkedCollections:required.length,matchingCollections:required.length-mismatched.length,mismatchedCollections:mismatched,complete:mismatched.length===0,authorityReady:false};
  }
 }
 catch(error){const message=String(error?.message||'');reconciliationError=/^[a-z_]+$/.test(message)?message:'archive_reconciliation_failed';}
 if(operationalComparison&&!operationalComparison.complete){
  importable=false;
  reconciliationError='archive_operational_mismatch';
 }
 return {authenticated:true,importable,state,counts,reconciliation,reconciliationError,operationalComparison,source:'historical_preliminary_not_current',authorityReady:false};
}
