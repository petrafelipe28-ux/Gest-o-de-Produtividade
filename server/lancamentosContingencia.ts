import {resourceBudget} from './resourceBudgetManager';
import {firebasePrimaryTarget} from './migrationAuthority';
import {isBorgesDateCorrection,isPickingProductionDateCorrection} from '../src/utils/declaredPicking0912';
import { createHash } from 'node:crypto';
import type { Lancamento, TempoOperacao } from '../src/types';
import { getRedisClient } from './redis';
import { caixaAliases } from './caixaLookupIndex';

export const JOURNAL = 'upstash:lancamentos:contingencia:v1';
export type Identity = { id: string; fingerprint: string };
export type Receipt = { fingerprint: string; response: any; tempos: TempoOperacao[]; rows: Lancamento[]; correctedIds?: string[]; removedRows?: Lancamento[]; firebaseCorrection?: { previousDigest:string; originals:Lancamento[] }; provisionalRemoval?: {previousDigest:string}; provisionalCompletion?: {previousDigest:string; originals:Lancamento[]}; pickingCompletions?: Array<{previousDigest:string; originals:Lancamento[]}> };
const fail = (msg: string) => Object.assign(new Error(msg), { statusCode: 503 });
function client() { if(firebasePrimaryTarget())throw fail('Diário Redis histórico protegido após a transferência para Firebase.');const c = getRedisClient(); if (!c) throw fail('Upstash indisponível; lançamento não confirmado.'); return c; }
export function modoContingencia() { return process.env.LANCAMENTOS_CONTINGENCIA === 'true'; }
function parse(raw: string): Receipt {
  const r = JSON.parse(raw);
  if (!r || typeof r.fingerprint !== 'string' || !Array.isArray(r.rows) || !Array.isArray(r.tempos) || !r.response ||
      r.rows.some((x: Lancamento) => !x.id || !x.caixa || !x.separador_id) ||
      r.tempos.some((x: TempoOperacao) => !x.id || !x.operadorId)) throw fail('Diário de contingência inválido.');
  return r;
}
export async function readContingencia(identity: Identity): Promise<Receipt | null> {
  if(firebasePrimaryTarget()){
    const receipt=await import('./lancamentoConfirmation').then(m=>m.getLancamentoConfirmation(identity));
    return receipt?{...receipt,rows:receipt.rows||receipt.response.lancamentos||[receipt.response.lancamento].filter(Boolean)}:null;
  }
  const raw = await client().hget(JOURNAL, 'r:' + identity.id);
  if (!raw) return null;
  const r = parse(raw);
  if (r.fingerprint !== identity.fingerprint) throw Object.assign(new Error('Identificador já usado para outro lote.'), { statusCode: 409 });
  return r;
}
/** Read-only lookup for receipts written before the hybrid boundary.
 * Unlike client(), this is permitted in Firebase-primary mode: Redis remains
 * the historical archive, never a destination for new writes.
 * Fail closed when historical Redis cannot be read; absence must be proven.
 */
export async function readHistoricalContingencia(identity: Identity): Promise<Receipt | null> {
  const redis=getRedisClient();
  if(!redis)throw fail('Histórico Redis indisponível; não é possível validar confirmação anterior.');
  // Fence a historical lookup against concurrent journal correction/removal.
  // An absent receipt is not proof of absence if the archive revision changed.
  const before=await redis.hget(JOURNAL,'__revision');
  if(!before||!/^\\d+$/.test(String(before)))throw fail('Revisão do histórico Redis indisponível.');
  const raw=await redis.hget(JOURNAL,'r:'+identity.id);
  const after=await redis.hget(JOURNAL,'__revision');
  if(before!==after)throw fail('Histórico Redis alterado durante a consulta; tente novamente.');
  if(!raw)return null;
  const receipt=parse(raw);
  if(receipt.fingerprint!==identity.fingerprint)
    throw Object.assign(new Error('Identificador já usado para outro lote histórico.'),{statusCode:409});
  return receipt;
}

export async function loadContingenciaIdentificada(): Promise<Array<{id:string;receipt:Receipt}>> {
  if(firebasePrimaryTarget())return []; // Historical receipts were imported; never replay the old source.
  const c=client();
  // Avoid transferring the much larger set of duplicate alias fields.
  for(let attempt=0;attempt<3;attempt++){
    const revision=await c.hget(JOURNAL,'__revision');
    const receipts=new Map<string,Receipt>();
    let cursor='0';
    do{
      const [next,fields]=await c.hscan(JOURNAL,cursor,'MATCH','r:*','COUNT',256);
      cursor=next;
      for(let n=0;n<fields.length;n+=2)receipts.set(fields[n].slice(2),parse(fields[n+1]));
    }while(cursor!=='0');
    if(revision===await c.hget(JOURNAL,'__revision'))return [...receipts].map(([id,receipt])=>({id,receipt}));
  }
  throw fail('Diário atualizado durante a recuperação; tente novamente.');
}
export async function loadContingencia(): Promise<Receipt[]> { return (await loadContingenciaIdentificada()).map(r=>r.receipt); }
const COMMIT = `
local old = redis.call('HGET', KEYS[1], ARGV[1])
if old then return old end
local aliases = cjson.decode(ARGV[3])
for _, alias in ipairs(aliases) do
  if redis.call('HEXISTS', KEYS[1], alias) == 1 then return redis.error_reply('CONTINGENCIA_DUPLICADA') end
end
local fields = {ARGV[1], ARGV[2]}
for _, alias in ipairs(aliases) do table.insert(fields, alias); table.insert(fields, ARGV[1]) end
redis.call('HSET', KEYS[1], unpack(fields))
redis.call('HINCRBY', KEYS[1], '__revision', 1)
redis.call('PERSIST', KEYS[1])
return ARGV[2]`;
// COMMIT checks one alias at a time, followed by a single HSET and metadata writes.
resourceBudget.registerScript(COMMIT,args=>{try{return 5+JSON.parse(String(args[5])).length;}catch{return 3505;}});
export async function commitContingencia(identity: Identity, rows: Lancamento[], response: any, tempos: TempoOperacao[]) {
  if(firebasePrimaryTarget())return import('./firestorePickingJournal').then(m=>m.commitFirestorePicking(identity,rows,[],response,tempos));
  const aliases = [...new Set(rows.flatMap(row => [...caixaAliases(row.caixa), ...caixaAliases(row.pedido || '')]).map(k => 'a:' + k))];
  if (aliases.length > 3500) throw fail('Divida o lote de contingência em lotes menores.');
  const payload = JSON.stringify({ fingerprint: identity.fingerprint, rows, response, tempos });
  if (Buffer.byteLength(payload) > 750000) throw fail('Lote de contingência muito grande.');
  const raw = await client().eval(COMMIT, 1, JOURNAL, 'r:' + identity.id, payload, JSON.stringify(aliases));
  const r = parse(String(raw));
  if (r.fingerprint !== identity.fingerprint) throw Object.assign(new Error('Identificador já usado para outro lote.'), {statusCode:409});
  return r;
}


// Administrative correction of existing journal rows. Preserve original receipts, fingerprints,
// alias indexes and historical timing records; atomically update only the affected receipts.
const CORRECT = "for i=1,#ARGV-2,3 do if redis.call('HGET',KEYS[1],ARGV[i]) ~= ARGV[i+1] then return redis.error_reply('CONTINGENCIA_MODIFICADA') end end if redis.call('HEXISTS',KEYS[1],ARGV[#ARGV-1]) == 1 then return redis.error_reply('CORRECAO_JA_REGISTRADA') end for i=1,#ARGV-2,3 do redis.call('HSET',KEYS[1],ARGV[i],ARGV[i+2]) end redis.call('HSET',KEYS[1],ARGV[#ARGV-1],ARGV[#ARGV]) redis.call('HINCRBY',KEYS[1],'__revision',1) redis.call('PERSIST',KEYS[1]) return 1";
export async function corrigirSeparadorContingencia(id: string, selected: Lancamento[], from: {id:string; nome:string}, to: {id:string; nome:string}, targetDate?:string) {
  const c = client();
  const fields = await c.hgetall(JOURNAL);
  const auditKey = 'c:' + id;
  const wanted = new Map(selected.map(row => [row.id,row]));
  const shift = id === 'admin_20261204_itallo_gustavo_3_v1';
  if (wanted.size !== (shift ? 3 : 31) || from.id === to.id || (shift && (from.nome !== 'ITALLO' || to.nome !== 'GUSTAVO' || !targetDate || !Number.isFinite(Date.parse(targetDate))))) throw fail('Correção administrativa inválida.');
  const prior = fields[auditKey] ? JSON.parse(fields[auditKey]) : null;
  if (prior && (prior.from !== from.id || prior.to !== to.id || JSON.stringify(prior.ids) !== JSON.stringify([...wanted.keys()].sort()))) throw fail('Correção anterior divergente.');
  const found = new Map<string,Lancamento>();
  const args: string[] = [];
  let changed = 0;
  const now = new Date().toISOString();
  for (const [field,raw] of Object.entries(fields)) {
    if (!field.startsWith('r:')) continue;
    const receipt = parse(raw);
    const replacements = new Map<string,Lancamento>();
    const originals: Lancamento[] = [];
    const previousDigest = createHash('sha256').update(JSON.stringify([receipt.fingerprint,receipt.rows,receipt.tempos,receipt.response])).digest('hex');
    for (const row of receipt.rows) {
      const expected = wanted.get(row.id);
      if (!expected) continue;
      if (found.has(row.id) || row.caixa !== expected.caixa || row.pedido !== expected.pedido || ![from.id,to.id].includes(row.separador_id)) throw fail('Conflito no diário para caixa '+expected.caixa);
      if (row.separador_id === to.id && !prior) throw fail('Atribuição já alterada sem comprovante de correção.');
      const next = row.separador_id === from.id ? {...row,separador_id:to.id,separador_nome:to.nome,...(shift?{data:targetDate!}:{}),updatedAt:now} : row;
      found.set(row.id,next);
      if (next !== row) { replacements.set(row.id,next); originals.push(row); changed++; }
    }
    if (!replacements.size) continue;
    if (!Array.isArray(receipt.response.lancamentos) || [...replacements.keys()].some(key=>!receipt.response.lancamentos.some((l:Lancamento)=>l.id===key))) throw fail('Comprovante de lote inconsistente.');
    receipt.rows = receipt.rows.map(row=>replacements.get(row.id)||row);
    receipt.response = {...receipt.response,lancamentos:receipt.response.lancamentos.map((row:Lancamento)=>replacements.get(row.id)||row)};
    receipt.correctedIds = [...new Set([...(receipt.correctedIds||[]),...replacements.keys()])];
    if(shift) { if(receipt.firebaseCorrection) throw fail('Correção Firebase anterior não conciliada.'); receipt.firebaseCorrection={previousDigest,originals}; }
    args.push(field,raw,JSON.stringify(receipt));
  }
  if (found.size !== wanted.size) throw fail('Nem todas as caixas foram localizadas no diário; nenhuma alteração aplicada.');
  if (prior) {
    if (changed) throw fail('Correção anterior inconsistente.');
    return {rows:[...found.values()],changed:0,replayed:true};
  }
  if (changed !== wanted.size) throw fail('Correção incompleta.');
  const audit = JSON.stringify({from:from.id,to:to.id,ids:[...wanted.keys()].sort(),at:now});
  const result = await c.eval(CORRECT,1,JOURNAL,...args,auditKey,audit);
  if (Number(result)!==1) throw fail('Correção não confirmada.');
  return {rows:[...found.values()],changed,replayed:false};
}


// One explicitly authorized historical batch correction. Keep original rows for audit,
// remove them from replay, and release their alias indexes in the same atomic operation.
const REMOVE_ADMIN = `
local changes=cjson.decode(ARGV[1])
local aliases=cjson.decode(ARGV[2])
if redis.call('HEXISTS',KEYS[1],ARGV[3])==1 then return redis.error_reply('RETIRADA_JA_REGISTRADA') end
for _,v in ipairs(changes) do
  if redis.call('HGET',KEYS[1],v.field)~=v.old then return redis.error_reply('CONTINGENCIA_MODIFICADA') end
end
for _,v in ipairs(aliases) do
  if redis.call('HGET',KEYS[1],v.key)~=v.owner then return redis.error_reply('INDICE_MODIFICADO') end
end
for _,v in ipairs(changes) do redis.call('HSET',KEYS[1],v.field,v.next) end
for _,v in ipairs(aliases) do redis.call('HDEL',KEYS[1],v.key) end
redis.call('HSET',KEYS[1],ARGV[3],ARGV[4])
redis.call('HINCRBY',KEYS[1],'__revision',1)
redis.call('PERSIST',KEYS[1])
return 1`;
export async function retirarItalloContingencia(pairs: string[], operatorId: string, current: Lancamento[]) {
  const c=client();
  const fields=await c.hgetall(JOURNAL);
  const auditKey='c:admin_20261203_itallo_retirada_29_v1';
  const requested=[...new Set(pairs)].sort();
  if(requested.length!==29 || pairs.length!==29) throw fail('Lista de retirada inválida.');
  const pair=(row:Lancamento)=>row.caixa+':'+row.pedido;
  if(fields[auditKey]) {
    const audit=JSON.parse(fields[auditKey]);
    if(audit.operatorId!==operatorId || JSON.stringify(audit.pairs)!==JSON.stringify(requested) || !Array.isArray(audit.rows) || audit.rows.length!==29) throw fail('Retirada anterior divergente.');
    return {rows:audit.rows as Lancamento[],changed:0,replayed:true};
  }
  const wanted=new Set(requested);
  const found=new Map<string,Lancamento>();
  const changes:Array<{field:string;old:string;next:string}>=[];
  const aliases=new Map<string,string>();
  const keys=(row:Lancamento)=>[...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido||'')].map(k=>'a:'+k))];
  for(const [field,raw] of Object.entries(fields)) {
    if(!field.startsWith('r:')) continue;
    const receipt=parse(raw);
    const removed=receipt.rows.filter(row=>wanted.has(pair(row)));
    if(!removed.length) continue;
    if(!Array.isArray(receipt.response.lancamentos)) throw fail('Retirada exige comprovante de lote administrativo.');
    for(const row of removed) {
      const matches=current.filter(l=>l.caixa===row.caixa && l.pedido===row.pedido);
      if(found.has(pair(row)) || row.separador_id!==operatorId || row.autor!=='Importação administrativa (contingência)' || matches.length!==1 || matches[0].id!==row.id || matches[0].separador_id!==operatorId || !receipt.response.lancamentos.some((l:Lancamento)=>l.id===row.id)) throw fail('Registro divergente: '+row.caixa);
      found.set(pair(row),row);
      for(const key of keys(row)) {
        if(fields[key]!==field || (aliases.has(key)&&aliases.get(key)!==field)) throw fail('Índice de duplicidade divergente: '+row.caixa);
        aliases.set(key,field);
      }
    }
    const ids=new Set(removed.map(row=>row.id));
    receipt.rows=receipt.rows.filter(row=>!ids.has(row.id));
    receipt.removedRows=[...(receipt.removedRows||[]),...removed];
    receipt.response={...receipt.response,lancamentos:receipt.response.lancamentos.filter((row:Lancamento)=>!ids.has(row.id)),totalInserted:receipt.rows.length};
    changes.push({field,old:raw,next:JSON.stringify(receipt)});
  }
  if(found.size!==29) throw fail('Nem todos os 29 pedidos estão no diário. Nenhum foi retirado.');
  const removedIds=new Set([...found.values()].map(row=>row.id));
  for(const row of current) if(!removedIds.has(row.id) && keys(row).some(key=>aliases.has(key))) throw fail('Índice compartilhado com outro lançamento.');
  const rows=[...found.values()];
  const audit=JSON.stringify({operatorId,pairs:requested,rows,at:new Date().toISOString()});
  const result=await c.eval(REMOVE_ADMIN,1,JOURNAL,JSON.stringify(changes),JSON.stringify([...aliases].map(([key,owner])=>({key,owner}))),auditKey,audit);
  if(Number(result)!==1) throw fail('Retirada não confirmada.');
  return {rows,changed:rows.length,replayed:false};
}

/** Withdraw only the eleven explicitly superseded provisional Lucas boxes, with an audit and atomic alias release. */
export async function retirarLucasProvisorios11(operatorId:string,current:Lancamento[]){
  const c=client();
  const expected=["1667001493","1667001515","1667001523","1667001574","1667001582","1667001612","1667001655","1667001671","1667001701","1667001710","1667001728"];
  const field='r:admin_20261204_lucas_provisorios_21_v1';
  const auditKey='c:admin_20261204_reconciliar_474_v1';
  const fields=await c.hgetall(JOURNAL);
  if(fields[auditKey]){
    const audit=JSON.parse(fields[auditKey]);
    if(audit.operatorId!==operatorId||JSON.stringify(audit.caixas)!==JSON.stringify(expected)||audit.rows?.length!==11)throw fail('Auditoria anterior divergente.');
    return {rows:audit.rows as Lancamento[],changed:0,replayed:true};
  }
  const raw=fields[field];
  if(!raw)throw fail('Lote provisório original não localizado.');
  const receipt=parse(raw);
  if(receipt.tempos.length||receipt.rows.length!==21||receipt.provisionalRemoval||!Array.isArray(receipt.response.lancamentos)||receipt.rows.some(row=>row.separador_id!==operatorId||row.pedido!==''||row.itens!==0||row.pedidoPendente!==true))throw fail('Lote original não corresponde aos provisórios de Lucas.');
  const removed=receipt.rows.filter(row=>expected.includes(row.caixa));
  if(removed.length!==11||new Set(removed.map(row=>row.caixa)).size!==11)throw fail('Lista de retirada incompleta.');
  const ids=new Set(removed.map(row=>row.id));
  const aliases=new Map<string,string>();
  for(const row of removed){
    const matches=current.filter(l=>l.caixa===row.caixa);
    if(matches.length!==1||matches[0].id!==row.id||matches[0].pedidoPendente!==true||matches[0].pedido!==''||matches[0].itens!==0)throw fail('Registro provisório alterado: '+row.caixa);
    for(const key of caixaAliases(row.caixa).map(k=>'a:'+k)){
      if(fields[key]!==field)throw fail('Índice de duplicidade divergente.');
      aliases.set(key,field);
    }
  }
  if(current.some(row=>!ids.has(row.id)&&[...caixaAliases(row.caixa),...caixaAliases(row.pedido||'')].some(k=>aliases.has('a:'+k))))throw fail('Índice compartilhado com outro lançamento.');
  const previousDigest=createHash('sha256').update(JSON.stringify([receipt.fingerprint,receipt.rows,receipt.tempos,receipt.response])).digest('hex');
  receipt.rows=receipt.rows.filter(row=>!ids.has(row.id));
  receipt.removedRows=[...(receipt.removedRows||[]),...removed];
  receipt.response={...receipt.response,lancamentos:receipt.response.lancamentos.filter((row:Lancamento)=>!ids.has(row.id)),totalInserted:receipt.rows.length};
  receipt.provisionalRemoval={previousDigest};
  const audit=JSON.stringify({operatorId,caixas:expected,rows:removed,at:new Date().toISOString()});
  const result=await c.eval(REMOVE_ADMIN,1,JOURNAL,JSON.stringify([{field,old:raw,next:JSON.stringify(receipt)}]),JSON.stringify([...aliases].map(([key,owner])=>({key,owner}))),auditKey,audit);
  if(Number(result)!==1)throw fail('Retirada não confirmada.');
  return {rows:removed,changed:removed.length,replayed:false};
}

// Confirm the explicitly authorized list in one compare-and-swap operation.
// Existing receipts, original timestamps and audit rows survive every retry.
const RECONCILE_673 = `
if redis.call('HEXISTS',KEYS[1],ARGV[3])==1 then return redis.error_reply('LISTA_JA_REGISTRADA') end
if (redis.call('HGET',KEYS[1],'__revision') or '0')~=ARGV[5] then return redis.error_reply('DIARIO_MODIFICADO') end
local changes=cjson.decode(ARGV[1])
local aliases=cjson.decode(ARGV[2])
for _,v in ipairs(changes) do
  if (redis.call('HGET',KEYS[1],v.field) or '')~=v.old then return redis.error_reply('CONTINGENCIA_MODIFICADA') end
end
for _,v in ipairs(aliases) do
  if (redis.call('HGET',KEYS[1],v.key) or '')~=v.old then return redis.error_reply('INDICE_MODIFICADO') end
end
for _,v in ipairs(changes) do redis.call('HSET',KEYS[1],v.field,v.next) end
for _,v in ipairs(aliases) do redis.call('HSET',KEYS[1],v.key,v.owner) end
redis.call('HSET',KEYS[1],ARGV[3],ARGV[4])
redis.call('HINCRBY',KEYS[1],'__revision',1)
redis.call('PERSIST',KEYS[1])
return 1`;
// RECONCILE_673 reads and writes each affected receipt and alias exactly once.
resourceBudget.registerScript(RECONCILE_673,args=>{try{return 6+2*(JSON.parse(String(args[3])).length+JSON.parse(String(args[4])).length);}catch{return 12006;}});
export async function reconciliarDiario673(identity:Identity, additions:Lancamento[], replacements:Array<{original:Lancamento;next:Lancamento}>){
  const c=client(),fields=await c.hgetall(JOURNAL),auditKey='c:'+identity.id,newField='r:'+identity.id;
  if(fields[auditKey]){
    const audit=JSON.parse(fields[auditKey]);
    if(audit.fingerprint!==identity.fingerprint)throw fail('Lista anterior divergente.');
    return {replayed:true,inserted:0,updated:0};
  }
  if(additions.length!==91||fields[newField])throw fail('Quantidade nova divergente da lista esperada.');
  const wanted=new Map(replacements.map(p=>[p.original.id,p]));
  if(wanted.size!==replacements.length)throw fail('Correções repetidas.');
  const changes:Array<{field:string;old:string;next:string}>=[];
  const aliases=new Map<string,{key:string;old:string;owner:string}>();
  const reserve=(row:Lancamento,field:string,existing:boolean)=>{
    for(const key of [...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido)].map(k=>'a:'+k))]){
      const old=fields[key]||'';
      if((old&&old!==field)||(!existing&&old)|| (aliases.has(key)&&aliases.get(key)!.owner!==field))throw fail('Conflito de identificação: '+row.caixa);
      if(!old)aliases.set(key,{key,old,owner:field});
    }
  };
  for(const [field,raw] of Object.entries(fields)){
    if(!field.startsWith('r:'))continue;
    const receipt=parse(raw),patches=receipt.rows.filter(row=>wanted.has(row.id));
    if(!patches.length)continue;
    if(receipt.provisionalCompletion||receipt.firebaseCorrection||receipt.tempos.length||!Array.isArray(receipt.response.lancamentos))throw fail('Comprovante exige conciliação específica: '+field);
    const previousDigest=createHash('sha256').update(JSON.stringify([receipt.fingerprint,receipt.rows,receipt.tempos,receipt.response])).digest('hex');
    const mapped=new Map<string,Lancamento>();
    for(const old of patches){
      const p=wanted.get(old.id)!;
      if(!old.pedidoPendente||old.itens!==0||old.caixa!==p.original.caixa||old.pedido!==p.original.pedido||old.separador_id!==p.original.separador_id||
         p.next.id!==old.id||p.next.caixa!==old.caixa||p.next.data!==old.data||p.next.separador_id!==old.separador_id||
         (old.pedido&&old.pedido!==p.next.pedido)||!/^\d{9}$/.test(p.next.pedido)||!receipt.response.lancamentos.some((r:Lancamento)=>r.id===old.id))throw fail('Provisório original divergente: '+old.caixa);
      for(const key of caixaAliases(old.caixa).map(k=>'a:'+k))if(fields[key]!==field)throw fail('Índice de caixa divergente.');
      reserve(p.next,field,true);mapped.set(old.id,p.next);wanted.delete(old.id);
    }
    receipt.rows=receipt.rows.map(r=>mapped.get(r.id)||r);
    receipt.response={...receipt.response,lancamentos:receipt.response.lancamentos.map((r:Lancamento)=>mapped.get(r.id)||r)};
    receipt.provisionalCompletion={previousDigest,originals:patches};
    changes.push({field,old:raw,next:JSON.stringify(receipt)});
  }
  if(wanted.size)throw fail('Provisórios não localizados no diário.');
  for(const row of additions)reserve(row,newField,false);
  const newReceipt:Receipt={fingerprint:identity.fingerprint,rows:additions,tempos:[],response:{lancamentos:additions,totalInserted:additions.length}};
  changes.push({field:newField,old:'',next:JSON.stringify(newReceipt)});
  const audit=JSON.stringify({fingerprint:identity.fingerprint,at:new Date().toISOString(),inserted:additions.length,updated:replacements.length,originals:replacements.map(p=>p.original)});
  if(Number(await c.eval(RECONCILE_673,1,JOURNAL,JSON.stringify(changes),JSON.stringify([...aliases.values()]),auditKey,audit,fields.__revision||'0'))!==1)throw fail('Conciliação não confirmada.');
  return {replayed:false,inserted:additions.length,updated:replacements.length};
}

// Atomic generic picking reconciliation. Read only affected receipts and aliases, never HGETALL.
export async function reconciliarDiarioPicking(identity:Identity, additions:Lancamento[], replacements:Array<{original:Lancamento;next:Lancamento}>,response:any){
 if(firebasePrimaryTarget()){
  const receipt=await import('./firestorePickingJournal').then(m=>m.commitFirestorePicking(identity,additions,replacements,response));
  for(const patch of replacements){const saved=receipt.rows.find(row=>row.id===patch.next.id);if(saved)Object.assign(patch.next,saved);}
  return;
 }
 const c=client(),auditKey='c:'+identity.id,newField='r:'+identity.id;
 if(additions.length+replacements.length>32||!replacements.length)throw fail('Conciliação de picking inválida.');
 const revision=await c.hget(JOURNAL,'__revision')||'0';
 const audit=await c.hget(JOURNAL,auditKey);
 if(audit){if(JSON.parse(audit).fingerprint!==identity.fingerprint)throw fail('Conciliação divergente.');throw Object.assign(new Error('Conciliação já registrada; recarregue o histórico antes de repetir.'),{statusCode:409});}
 const groups=new Map<string,typeof replacements>();
 const keyFor=(row:Lancamento)=>'a:'+caixaAliases(row.caixa)[0];
 const owners=await c.hmget(JOURNAL,...replacements.map(patch=>keyFor(patch.original)));
 for(const [index,patch] of replacements.entries()){
  const owner=owners[index];
  if(!owner||!owner.startsWith('r:'))throw fail('Caixa não localizada no diário: '+patch.original.caixa);
  const group=groups.get(owner)||[];group.push(patch);groups.set(owner,group);
 }
 const changes:Array<{field:string;old:string;next:string}>=[];
 const aliases=new Map<string,{key:string;old:string;owner:string}>();
 const reserve=async(row:Lancamento,field:string,existing:boolean)=>{
  const keys=[...new Set([...caixaAliases(row.caixa),...caixaAliases(row.pedido||'')].map(k=>'a:'+k))];
  const owners=await c.hmget(JOURNAL,...keys);
  keys.forEach((key,i)=>{
   const old=owners[i]||'';
   if((old&&old!==field)||(!existing&&old)||(aliases.has(key)&&aliases.get(key)!.owner!==field))throw fail('Conflito de identificação: '+row.caixa);
   if(!old)aliases.set(key,{key,old,owner:field});
  });
 };
 for(const [field,patches] of groups){
  const raw=await c.hget(JOURNAL,field);if(!raw)throw fail('Comprovante ausente.');
  const receipt=parse(raw);
  if(receipt.tempos.length||receipt.provisionalCompletion||receipt.provisionalRemoval||receipt.firebaseCorrection||!Array.isArray(receipt.response.lancamentos))throw fail('Comprovante exige conciliação específica.');
  const previousDigest=createHash('sha256').update(JSON.stringify([receipt.fingerprint,receipt.rows,receipt.tempos,receipt.response])).digest('hex');
  const mapped=new Map<string,Lancamento>(),originals:Lancamento[]=[];
  for(const p of patches){
   const old=receipt.rows.find(row=>row.id===p.original.id),next=p.next;
   if(mapped.has(p.original.id))throw fail('Complemento repetido.');
   const productionDateOnly=!!old&&isPickingProductionDateCorrection(old,next.data,next.dataCaptacao)&&next.pedido===old.pedido&&next.itens===old.itens&&!!next.pedidoPendente===!!old.pedidoPendente&&next.pickingSemHorario===true&&field.startsWith('r:picking_');
   const dateOnly=productionDateOnly||!!old&&isBorgesDateCorrection(old,next.data)&&next.pedido===''&&next.pedidoPendente===true&&next.itens===0&&next.pickingSemHorario===true;
   if(!old||(!productionDateOnly&&(!old.pedidoPendente||old.itens!==0))||old.itens!==p.original.itens||!!old.pedidoPendente!==!!p.original.pedidoPendente||old.caixa!==p.original.caixa||old.pedido!==p.original.pedido||old.data!==p.original.data||old.separador_id!==p.original.separador_id||
      next.id!==old.id||next.caixa!==old.caixa||(!dateOnly&&next.data!==old.data)||next.separador_id!==old.separador_id||(old.pedido&&old.pedido!==next.pedido)||(!dateOnly&&!/^\d{9}$/.test(next.pedido))||
      (next.pedidoPendente?next.itens!==0:!Number.isSafeInteger(next.itens)||next.itens<=0)||!receipt.response.lancamentos.some((row:Lancamento)=>row.id===old.id))throw fail('Provisório original divergente: '+p.original.caixa);
   // Every old box alias must still belong to its original receipt.
   const oldKeys=caixaAliases(old.caixa).map(k=>'a:'+k);
   if((await c.hmget(JOURNAL,...oldKeys)).some(owner=>owner!==field))throw fail('Índice de caixa divergente.');
   await reserve(next,field,true);mapped.set(old.id,next);originals.push(old);
  }
  receipt.rows=receipt.rows.map(row=>mapped.get(row.id)||row);
  receipt.response={...receipt.response,lancamentos:receipt.response.lancamentos.map((row:Lancamento)=>mapped.get(row.id)||row)};
  receipt.pickingCompletions=[...(receipt.pickingCompletions||[]),{previousDigest,originals}];
  const next=JSON.stringify(receipt);if(Buffer.byteLength(next)>750000)throw fail('Comprovante muito grande.');
  changes.push({field,old:raw,next});
 }
 for(const row of additions)await reserve(row,newField,false);
 if(additions.length){
  const next=JSON.stringify({fingerprint:identity.fingerprint,rows:additions,tempos:[],response});
  if(Buffer.byteLength(next)>750000)throw fail('Comprovante muito grande.');
  changes.push({field:newField,old:'',next});
 }
 const auditValue=JSON.stringify({fingerprint:identity.fingerprint,at:new Date().toISOString(),inserted:additions.length,updated:replacements.length,originals:replacements.map(p=>p.original)});
 if(Number(await c.eval(RECONCILE_673,1,JOURNAL,JSON.stringify(changes),JSON.stringify([...aliases.values()]),auditKey,auditValue,revision))!==1)throw fail('Conciliação não confirmada.');
}

/** Recover an uncertain completion only from the durable, audited receipt.
 * The expected state is compared with the actual row, never fabricated locally.
 */
export async function recoverPickingCompletions(replacements:Array<{original:Lancamento;next:Lancamento}>):Promise<Lancamento[]>{
 if(firebasePrimaryTarget())return import('./firestorePickingJournal').then(m=>m.recoverFirestorePicking(replacements)) as Promise<Lancamento[]>;
 const c=client();
 if(!replacements.length||replacements.length>32)return [];
 const revision=await c.hget(JOURNAL,'__revision');
 const owners=await c.hmget(JOURNAL,...replacements.map(p=>'a:'+caixaAliases(p.original.caixa)[0]));
 const fields=[...new Set(owners.filter((key):key is string=>typeof key==='string'&&key.startsWith('r:')))];
 if(!fields.length)return [];
 const raw=await c.hmget(JOURNAL,...fields);
 const receipts=new Map(fields.flatMap((field,i)=>raw[i]?[[field,parse(raw[i]!)] as const]:[]));
 const sameCore=(a:Lancamento,b:Lancamento)=>a.id===b.id&&a.caixa===b.caixa&&a.pedido===b.pedido&&a.data===b.data&&a.separador_id===b.separador_id&&a.itens===b.itens&&!!a.pedidoPendente===!!b.pedidoPendente;
 const recovered:Lancamento[]=[];
 for(const [index,p] of replacements.entries()){
  const receipt=receipts.get(owners[index]||'');
  if(!receipt||!receipt.pickingCompletions?.some(step=>step.originals.some(old=>sameCore(old,p.original))))continue;
  const row=receipt.rows.find(item=>sameCore(item,p.next));
  if(row)recovered.push(row);
 }
 return revision===await c.hget(JOURNAL,'__revision')?recovered:[];
}
