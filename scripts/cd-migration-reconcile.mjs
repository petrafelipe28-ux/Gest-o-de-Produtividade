// Pure reconciliation. No network, logging, mutation of the source, or authority switch.
import {createHash} from 'node:crypto';
export const stable = value => JSON.stringify(sort(value));
function sort(value) {
 if(Array.isArray(value))return value.map(sort);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sort(value[k])]));
 return value;
}
export const digest = value => createHash('sha256').update(value).digest('hex');
const core=r=>stable([r.id,r.caixa,r.pedido,r.separador_id,r.data,r.itens,!!r.pedidoPendente]);
const validId=id=>typeof id==='string'&&!!id&&!id.includes('/')&&!['.','..'].includes(id)&&!/^__.*__$/.test(id)&&Buffer.byteLength(id)<=1500;
export function authorizedCorrection(old,next,receipt){
 if(attributionChanged(old,next))return false;
 const originals=[...(receipt.firebaseCorrection?.originals||[]),...(receipt.provisionalCompletion?.originals||[]),...(receipt.pickingCompletions||[]).flatMap(s=>s.originals||[])];
 if(originals.some(o=>core(o)===core(old)))return true;
 return !!receipt.correctedIds?.includes(next.id)&&!attributionChanged(old,next)&&old.caixa===next.caixa&&old.pedido===next.pedido&&old.data===next.data&&old.itens===next.itens&&!!old.pedidoPendente===!!next.pedidoPendente;
}
function attributionChanged(old,next){
 return ['autor','autor_id','autor_email','supervisor_id','supervisor_nome'].some(k=>old[k]!==undefined&&stable(old[k])!==stable(next[k]));
}
export function aliasesFor(value){
 const raw=String(value||'').trim().toUpperCase(),clean=raw.replace(/[\x00-\x1F\x7F]/g,'').trim();
 if(!clean||clean==='PED-000'||clean==='PED-')return [];
 const stripped=clean.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i,''),digits=stripped.replace(/\D/g,'');
 return [...new Set(['raw:'+raw,'clean:'+clean,...(stripped?['prefix:'+stripped]:[]),...(digits?['digits:'+digits.replace(/^0+/, '')]:[])])];
}
function array(snapshot,key,required=true){
 const raw=snapshot.strings[key];
 if(raw==null){if(required)throw Error('source_array_missing');return [];}
 const rows=JSON.parse(raw);if(!Array.isArray(rows))throw Error('source_array_invalid');return rows;
}
function entries(snapshot,key,required=false){
 const h=snapshot.hashes[key];if(!h){if(required)throw Error('source_hash_missing');return [];}
 if(!Array.isArray(h.entries)||(snapshot.format==='raw-forensic-v1'?h.evidence!=='captured_unverified':stable(h.pre)!==stable(h.post)||h.countBefore!==h.entries.length||h.countAfter!==h.entries.length))throw Error('source_hash_changed');
 const seen=new Set();for(const e of h.entries){if(!Array.isArray(e)||e.length!==2||typeof e[0]!=='string'||typeof e[1]!=='string'||seen.has(e[0]))throw Error('source_hash_invalid');seen.add(e[0]);}
 return h.entries;
}
export class ReconciliationBlocked extends Error {
 constructor(summary){super('reconciliation_blocked');this.summary=summary;}
}
export function requireImportable(result){
 if(result.summary.forensic)throw Error('forensic_snapshot_not_importable');
 if(result.summary.conflictIds||result.summary.invalid||result.summary.invalidReceipts||result.summary.timeConflicts||result.summary.invalidProvisional)throw new ReconciliationBlocked(result.summary);
 return result;
}
export function reconcile(snapshot){
 if(!['operational-preliminary-v1','raw-forensic-v1'].includes(snapshot?.format)||!snapshot.strings||!snapshot.hashes||!snapshot.partitions||snapshot.strings['upstash:lancamentos:dirty:v1']||(snapshot.format==='operational-preliminary-v1'&&(!Array.isArray(snapshot.issues)||snapshot.issues.length||!Array.isArray(snapshot.summary?.changed)||snapshot.summary.changed.length)))throw Error('source_not_stable');
 const manifest=JSON.parse(snapshot.strings['upstash:lancamentos:months:v1']),rows=new Map(),blocked=new Set(),removed=new Map(),journalIds=new Set(),months=new Set();
 if(manifest?.version!==1||!Array.isArray(manifest.parts)||!manifest.parts.length)throw Error('manifest_invalid');
 for(const p of manifest.parts){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)||months.has(p.month)||!Number.isSafeInteger(p.count)||p.count<0||!new RegExp('^upstash:lancamentos:month:'+p.month+':[a-f0-9]{64}$').test(p.key))throw Error('month_metadata_invalid');
  months.add(p.month);const raw=snapshot.partitions[p.key];if(typeof raw!=='string'||digest(raw)!==p.key.split(':').at(-1))throw Error('month_missing_or_invalid');
  const data=JSON.parse(raw);if(!Array.isArray(data)||data.length!==p.count)throw Error('month_count_invalid');
  for(const r of data){if(!validId(r?.id)||String(r.data||'').slice(0,7)!==p.month||rows.has(r.id))throw Error('month_duplicate_or_invalid');rows.set(r.id,r);}
 }
 const historical=rows.size,journal=snapshot.hashes['upstash:lancamentos:contingencia:v1'];
 if(snapshot.format==='raw-forensic-v1'?!journal?.capturedRevision:!journal?.revisionPresent||!journal.pre?.[0])throw Error('journal_not_verified');
 const sourceEntries=entries(snapshot,'upstash:lancamentos:contingencia:v1',true);
 const receipts=sourceEntries.filter(([f])=>f.startsWith('r:')).map(([f,raw])=>({id:f.slice(2),r:JSON.parse(raw)}));
 let invalidReceipts=0;
 for(const {id,r} of receipts){
  if(!validId(id)||!/^[a-zA-Z0-9_-]{16,100}$/.test(id)||!r||typeof r.fingerprint!=='string'||!r.fingerprint||!Array.isArray(r.rows)||!Array.isArray(r.tempos)||!r.response){invalidReceipts++;continue;}
  for(const x of r.removedRows||[]){if(!validId(x?.id))throw Error('tombstone_invalid');const old=removed.get(x.id);if(old&&core(old)!==core(x))blocked.add(x.id);removed.set(x.id,x);}
 }
 for(const {r} of receipts){
  if(!Array.isArray(r?.rows))continue;
  for(const x of r.rows){
   if(!validId(x?.id)||typeof x.caixa!=='string'||!x.caixa||typeof x.separador_id!=='string'||!x.separador_id||!Number.isFinite(Date.parse(x.data)))throw Error('journal_row_invalid');
   if(journalIds.has(x.id)){blocked.add(x.id);continue;}journalIds.add(x.id);
   if(removed.has(x.id)){blocked.add(x.id);continue;}
   const old=rows.get(x.id);
   if(old&&(core(old)!==core(x)||attributionChanged(old,x))&&!authorizedCorrection(old,x,r)){blocked.add(x.id);continue;}
   // Preserve the complete amended record, not just its numeric fields.
   rows.set(x.id,x);
  }
 }
 for(const id of removed.keys())rows.delete(id);
 const aliases=new Map();
 for(const r of rows.values())for(const a of new Set([...aliasesFor(r.caixa),...aliasesFor(r.pedido)])){
  const other=aliases.get(a);if(other&&other!==r.id){blocked.add(other);blocked.add(r.id);}else aliases.set(a,r.id);
 }
 const confirmed=[],provisional=[];let invalid=0,invalidProvisional=0;
 for(const r of rows.values()){
  if(r.pedidoPendente){
   provisional.push(r);
   if(r.pedidoPendente!==true||r.itens!==0||(r.pedido!==''&&!/^\d{9}$/.test(r.pedido)))invalidProvisional++;
  }else if(!r.pedido||!r.separador_id||!Number.isSafeInteger(r.itens)||r.itens<1||!Number.isFinite(Date.parse(r.data)))invalid++;
  else confirmed.push(r);
 }
 confirmed.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);provisional.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const records=[],destinations=new Set();
 function add(collection,id,data){
  if(!validId(id)||destinations.has(collection+'/'+id))throw Error('duplicate_or_invalid_destination');
  destinations.add(collection+'/'+id);records.push({collection,id,data});
 }
 for(const col of ['supervisores','separadores']){
  const items=array(snapshot,'upstash:'+col);if(!items.length)throw Error('cadastros_missing');
  for(const r of items){
   if(!validId(r?.id)||(col==='supervisores'?typeof r.email!=='string'||typeof r.name!=='string'||!r.passwordHash||!r.passwordSalt:typeof r.nome!=='string'||typeof r.ativo!=='boolean'))throw Error('cadastro_invalid');
   add(col,r.id,r);
  }
 }
 const cadastros=records.length;
 for(const r of confirmed)add('lancamentos',r.id,r);
 // Zero-material provisional rows must not be fabricated as confirmed launches.
 // Preserve them explicitly, with the original receipts, for the recovery adapter.
 for(const r of provisional)add('lancamentos',r.id,r);
 for(const {id,r} of receipts){
  if(!r?.response||!Array.isArray(r.tempos))continue;
  add('config','confirmacao_lancamento_'+id,{
   fingerprint:r.fingerprint,response:r.response,tempos:r.tempos,rows:r.rows,
   contingenciaMirrorDigest:digest(JSON.stringify([r.fingerprint,r.rows,r.tempos,r.response])),
   migrationReceipt:r
  });
 }
 for(const [id,row] of removed)add('config','migration_removed_'+id,{row,removed:true});
 const times=new Map();let timeConflicts=0;
 const timeRows=[...array(snapshot,'upstash:tempos_operacao'),...receipts.flatMap(x=>Array.isArray(x.r?.tempos)?x.r.tempos:[])];
 for(const t of timeRows){
  if(!validId(t?.id)){timeConflicts++;continue;}
  const old=times.get(t.id);if(old&&stable(old)!==stable(t)){timeConflicts++;continue;}times.set(t.id,t);
 }
 for(const [id,t] of times)add('tempos_operacao',id,t);
 for(const collection of ['tempos_ociosos','reinicios_produtividade'])for(const r of array(snapshot,'upstash:'+collection))add(collection,r.id,r);
 for(const [source,id] of [['upstash:config_tempos_operacao','tempos_operacao'],['upstash:metricas_controle','metricas_controle']]){
  const raw=snapshot.strings[source];if(raw==null)throw Error('control_missing');
  const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))throw Error('control_invalid');add('config',id,value);
 }
 const changes=entries(snapshot,'upstash:caixas_base:confirmed_changes:v1');
 const confirmedChanges={fields:changes.length,upserts:0,deletions:0,missingItem:0,invalid:0};
 for(const [field,raw] of changes){
  let c;try{c=JSON.parse(raw);}catch{confirmedChanges.invalid++;continue;}
  if(!c||typeof c!=='object'||String(c.code||'').trim().toUpperCase()!==field.trim().toUpperCase()||!Number.isFinite(Date.parse(c.at))){confirmedChanges.invalid++;continue;}
  if(!Object.hasOwn(c,'item')){confirmedChanges.missingItem++;continue;}
  if(c.item===null)confirmedChanges.deletions++;
  else if(c.item&&typeof c.item==='object'&&validId(c.item.id)&&String(c.item.caixa||'').trim().toUpperCase()===field.trim().toUpperCase())confirmedChanges.upserts++;
  else confirmedChanges.invalid++;
 }
 const pendingBoxes=array(snapshot,'caixas:importacao:pendentes:20261203',false);
 const summary={forensic:snapshot.format==='raw-forensic-v1',historical,journalRows:journalIds.size,removed:removed.size,conflictIds:blocked.size,
  provisional:provisional.length,invalid,invalidProvisional,invalidReceipts,timeConflicts,eligibleConfirmed:confirmed.length,
  cadastros,selectedLaunches:confirmed.length,remainingConfirmed:0,receipts:receipts.length,operationTimes:times.size,
  provisionalPreserved:provisional.length,tombstonesPreserved:removed.size,documents:records.length,
  confirmedChanges,pendingBoxes:pendingBoxes.length,
  sharepointOutboxFields:entries(snapshot,'sharepoint:pedidos:outbox:v1').length,
  sharepointAckFields:entries(snapshot,'sharepoint:pedidos:ack:v1').length,
  excludedIntervalFields:entries(snapshot,'cd:produtividade:intervalos-excluidos:v1').length,
  missingSourceKeys:Array.isArray(snapshot.summary?.missing)?snapshot.summary.missing.length:0,
  // A successful compiler is not a source freeze, box reconciliation or runtime handoff.
  authorityReady:false};
 return {records,summary,sourceDigest:digest(stable(snapshot)),sourceRevision:snapshot.format==='raw-forensic-v1'?journal.capturedRevision:journal.pre[0]};
}
