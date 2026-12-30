// Offline audit only; never outputs row contents or writes to Firebase/Redis.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {decryptRawSnapshot} from './cd-migration-raw-envelope.mjs';
import {verifySnapshotProof} from './cd-migration-snapshot-proof.mjs';
import {reconcile,requireImportable} from './cd-migration-reconcile.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
function audit(s){
 if(s.version!==1||s.status!=='raw-unreconciled')throw Error('invalid_snapshot');
 const h=s.hashes||{},t=s.strings||{},p=s.partitions||{},issues=[];
 const base=h['base:caixas:v2'],overlay=h['base:caixas:redis_primary:v1'];
 function boxes(hash,mode){
  if(!hash){issues.push(mode+'_missing');return new Map();}
  const out=new Map(),ids=new Set();
  for(const [field,raw] of Object.entries(hash)){
   if(!field.startsWith('box:'))continue;
   const row=JSON.parse(raw),code=String(row.caixa||'').trim().toUpperCase();
   if(!code||typeof row.id!=='string'||!row.id||field!=='box:'+(mode==='base'?row.id:code)||ids.has(row.id)||out.has(code)){issues.push(mode+'_invalid_box');continue;}
   out.set(code,row);ids.add(row.id);
  }
  if(!/^\d+$/.test(hash.__count||'')||Number(hash.__count)!==out.size||!hash.__revision)issues.push(mode+'_metadata_mismatch');
  return out;
 }
 const b=boxes(base,'base'),o=overlay?boxes(overlay,'overlay'):new Map();
 if(overlay&&overlay.__source_revision!==base?.__revision)issues.push('overlay_revision_mismatch');
 if(overlay&&(!/^\d+$/.test(overlay.__receipts||'')||Object.keys(overlay).length!==o.size+Number(overlay.__receipts)+4))issues.push('overlay_receipts_mismatch');
 const baseIds=new Set([...b.values()].map(r=>r.id));let overlap=0,idOverlap=0;
 for(const [code,row] of o){if(b.has(code))overlap++;if(baseIds.has(row.id))idOverlap++;}
 if(overlap||idOverlap)issues.push('overlay_conflicts_require_reconciliation');
 const counts={base:b.size,overlay:o.size,overlap,idOverlap,confirmedChanges:Object.keys(h['upstash:caixas_base:confirmed_changes:v1']||{}).length};
 const manifestRaw=t['upstash:lancamentos:months:v1'];const months=[];const seen=new Set();
 if(!manifestRaw)issues.push('manifest_missing');
 else{
  const m=JSON.parse(manifestRaw);
  if(m.version!==1||!Array.isArray(m.parts))throw Error('invalid_manifest');
  for(const part of m.parts){
   const raw=p[part.key];let status='missing',count=0;
   if(typeof raw==='string'){
    const rows=JSON.parse(raw);count=Array.isArray(rows)?rows.length:0;
    status=Array.isArray(rows)&&count===part.count&&digest(raw)===part.key.split(':').at(-1)?'hash_and_count_match':'invalid';
    if(status==='hash_and_count_match')for(const row of rows){if(typeof row.id!=='string'||!row.id||seen.has(row.id)||(part.month!=='sem-data'&&String(row.data||'').slice(0,7)!==part.month)){status='invalid';break;}seen.add(row.id);}
   }
   if(status!=='hash_and_count_match')issues.push('partition_'+status);
   months.push({month:part.month,expected:part.count,captured:count,status});
  }
 }
 if(t['upstash:lancamentos:dirty:v1'])issues.push('dirty_launch_history');
 const journal=h['upstash:lancamentos:contingencia:v1']||{};
 let receipts=0,rows=0,removed=0,corrections=0;
 for(const [field,raw] of Object.entries(journal)){
  if(!field.startsWith('r:'))continue;
  const receipt=JSON.parse(raw);receipts++;
  if(!Array.isArray(receipt.rows)||!Array.isArray(receipt.tempos)||typeof receipt.fingerprint!=='string'){issues.push('invalid_receipt');continue;}
  rows+=receipt.rows.length;removed+=(receipt.removedRows||[]).length;
  if(receipt.firebaseCorrection||receipt.provisionalRemoval||receipt.provisionalCompletion||receipt.pickingCompletions?.length||receipt.correctedIds?.length)corrections++;
 }
 const arrays={};
 for(const key of ['supervisores','separadores','tempos_ociosos','tempos_operacao','reinicios_produtividade']){
  const raw=t['upstash:'+key];if(raw==null){arrays[key]=null;issues.push(key+'_missing');continue;}
  const data=JSON.parse(raw);if(!Array.isArray(data)){issues.push(key+'_invalid');continue;}arrays[key]=data.length;
 }
 const knownMissing=new Set(['upstash:supervisores','upstash:separadores','upstash:tempos_ociosos','upstash:tempos_operacao','upstash:config_tempos_operacao','upstash:reinicios_produtividade','upstash:metricas_controle','upstash:lancamentos:months:v1','upstash:lancamentos:contingencia:v1','upstash:caixas_base:confirmed_changes:v1','upstash:recovery:unconfirmed-scans:v1','sharepoint:pedidos:outbox:v1','sharepoint:pedidos:ack:v1','caixas:importacao:pendentes:20261203','base:caixas:v2','base:caixas:redis_primary:v1']);
 const missing=Array.isArray(s.missing)?s.missing:[],missingSummary={known:missing.filter(k=>knownMissing.has(k)),operatorActivity:missing.filter(k=>typeof k==='string'&&k.startsWith('operador:estado_atividade:')).length,operatorLastScan:missing.filter(k=>typeof k==='string'&&k.startsWith('operador:last_bip:')).length};
 missingSummary.other=missing.length-missingSummary.known.length-missingSummary.operatorActivity-missingSummary.operatorLastScan;
 let root='not_present';if(s.integrity){try{verifySnapshotProof(s);root='verified';}catch{root='invalid';issues.push('snapshot_proof_invalid');}}
 let reconciliation={status:'blocked'};
 try{
  const normalized={format:'raw-forensic-v1',summary:{missing},strings:t,partitions:p,hashes:{}};
  for(const [key,hash] of Object.entries(h))normalized.hashes[key]={entries:Object.entries(hash),evidence:'captured_unverified',capturedRevision:hash.__revision??null};
  const result=reconcile(normalized);
  const separatorIds=new Set(result.records.filter(r=>r.collection==='separadores').map(r=>r.id));
  const missingLaunchOperators=result.records.filter(r=>r.collection==='lancamentos'&&(!r.data?.separador_id||!separatorIds.has(r.data.separador_id))).length;
  const missingTimeOperators=result.records.filter(r=>r.collection==='tempos_operacao'&&(!r.data?.operadorId||!separatorIds.has(r.data.operadorId))).length;
  reconciliation={status:missingLaunchOperators||missingTimeOperators?'blocked_missing_operator_relationships':'forensic_only_not_importable',summary:result.summary,missingLaunchOperators,missingTimeOperators};
 }catch(error){const message=String(error?.message||'');reconciliation={status:'blocked',reason:/^[a-z_]+$/.test(message)?message:'reconciliation_failed'};}
 return {status:'audit_only_not_importable',snapshotRoot:root,reconciliation,counts,months,journal:{receipts,rows,removed,corrections},arrays,
  intervalExclusions:Object.keys(h['cd:produtividade:intervalos-excluidos:v1']||{}).length,
  sharepointPending:h['sharepoint:pedidos:outbox:v1']?Object.keys(h['sharepoint:pedidos:outbox:v1']).length:null,
  sharepointAcks:h['sharepoint:pedidos:ack:v1']?Object.keys(h['sharepoint:pedidos:ack:v1']).length:null,
  missingKeyCount:missing.length,missingSummary,issues:[...new Set(issues)],
  mandatoryUnresolved:['old_firestore_only_data','confirmed_changes_and_tombstones','journal_reconciliation','cutover_delta','destination_validation']};
}
function main(){
 if(process.argv.includes('--self-test')){
  const r=audit({version:1,status:'raw-unreconciled',hashes:{},strings:{},partitions:{},missing:[]});
  if(r.status!=='audit_only_not_importable'||!r.issues.includes('base_missing')||!r.issues.includes('manifest_missing'))throw Error('test_failed');
  console.log('Self-test OK (synthetic, zero network).');return;
 }
 const file=process.argv[2],password=process.env.CD_MIGRATION_ARCHIVE_PASSWORD;
 if(!file||!password)throw Error('missing_archive_or_password');
 const bytes=readFileSync(file,'utf8'),expected=process.env.CD_MIGRATION_EXPECTED_ARCHIVE_SHA256;
 if(expected&&(!/^[a-f0-9]{64}$/.test(expected)||digest(bytes)!==expected))throw Error('archive_file_checksum_mismatch');
 const a=JSON.parse(bytes);
 console.log(JSON.stringify(audit(decryptRawSnapshot(a,password)),null,2));
}
try{main();}catch{console.error('Auditoria interrompida; verifique arquivo, senha e estrutura. Nenhum dado operacional foi impresso.');process.exitCode=1;}
