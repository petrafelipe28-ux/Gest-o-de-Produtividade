import {resourceBudget} from './resourceBudgetManager';
import {createHash,randomUUID} from 'node:crypto';
import type {CaixaBase} from '../src/types';
import {positiveMaterials} from '../src/utils/materialQuantity';

export const PRIMARY_CAIXAS='base:caixas:redis_primary:v1';
// Rows, metadata and receipts share one HSET: a failed write cannot leave a row without its receipt.
export const PRIMARY_CAIXAS_JOURNAL=PRIMARY_CAIXAS;
export const PRIMARY_CAIXAS_BASELINE='base:caixas:v2';
export const redisPrimaryEnabled=()=>process.env.REDIS_PRIMARY_TEMPORARY==='true';
export function redisPrimaryWriteAllowed(method:string,path:string){
 return method==='POST'&&['/caixas_base','/caixas_base/import','/importar','/import'].includes(path.toLowerCase().replace(/\/+$/,''));
}
const fail=(code:string,message:string,statusCode=503)=>Object.assign(new Error(message),{code,statusCode});
function canonical(row:CaixaBase){
 const {caixa,pedido,id,itens,data_captacao}=row;
 if(typeof caixa!=='string'||!caixa.trim()||typeof pedido!=='string'||!pedido.trim()||typeof id!=='string'||!id.trim()||positiveMaterials(itens)===null||(data_captacao!=null&&(typeof data_captacao!=='string'||!Number.isFinite(Date.parse(data_captacao)))))throw fail('INVALID_CAIXA','Caixa, pedido, materiais ou data inválidos.',400);
 const normalized={...row,caixa:caixa.trim().toUpperCase(),pedido:pedido.trim()};
 if(data_captacao==null)delete normalized.data_captacao;
 return normalized;
}
export function sameCaixa(a:CaixaBase,b:CaixaBase){
 return a.caixa.trim().toUpperCase()===b.caixa.trim().toUpperCase()&&a.pedido.trim()===b.pedido.trim()&&a.itens===b.itens&&(a.data_captacao==null&&b.data_captacao==null||a.data_captacao!=null&&b.data_captacao!=null&&Date.parse(a.data_captacao)===Date.parse(b.data_captacao))&&String(a.cep_entrega||'')===String(b.cep_entrega||'')&&String(a.rota||'')===String(b.rota||'');
}
/** Dedicated additive overlay. Never edits an official Firestore revision,
 * legacy journal, pending import or canonical baseline. All validation precedes writes. */
export const COMMIT_PRIMARY_CAIXAS=`
local function kind(k) local t=redis.call('TYPE',k); if type(t)=='table' then return t.ok end; return t end
if kind(KEYS[1])~='hash' then return {'error','BASE_UNAVAILABLE'} end
for i=2,3 do local t=kind(KEYS[i]); if t~='none' and t~='hash' then return {'error','WRONG_TYPE'} end end
local receipt=redis.call('HGET',KEYS[3],'receipt:'..ARGV[1])
if receipt then return {'replay',receipt} end
local base=redis.call('HGET',KEYS[1],'__revision')
local count=redis.call('HGET',KEYS[1],'__count')
if not base or not count or tonumber(count)~=redis.call('HLEN',KEYS[1])-2 then return {'error','BASE_INCOMPLETE'} end
if base~=ARGV[2] then return {'error','BASE_CHANGED'} end
local revision=redis.call('HGET',KEYS[2],'__revision') or ''
local source=redis.call('HGET',KEYS[2],'__source_revision')
local size=redis.call('HGET',KEYS[2],'__count')
local receipts=tonumber(redis.call('HGET',KEYS[2],'__receipts') or '0')
if redis.call('TTL',KEYS[2])>=0 then return {'error','PRIMARY_EXPIRES'} end
if source and source~=base then return {'error','BASE_CHANGED'} end
if revision~=ARGV[3] then return {'error','CONCURRENT_IMPORT'} end
if revision~='' and (not size or tonumber(size)+receipts+4~=redis.call('HLEN',KEYS[2])) then return {'error','PRIMARY_INCOMPLETE'} end
local rows=cjson.decode(ARGV[4]); local seen={}; local ids={}
for _,item in ipairs(rows) do
 if type(item.id)~='string' or type(item.caixa)~='string' or type(item.pedido)~='string' or type(item.itens)~='number' or item.itens<1 or item.itens%1~=0 then return {'error','INVALID_CAIXA'} end
 if seen[item.caixa] or ids[item.id] then return {'error','DUPLICATE_INPUT'} end
 seen[item.caixa]=true; ids[item.id]=true
 if redis.call('HEXISTS',KEYS[2],'box:'..item.caixa)==1 or redis.call('HEXISTS',KEYS[1],'box:'..item.id)==1 then return {'error','CONCURRENT_IMPORT'} end
end
local audit=cjson.decode(ARGV[5])
if audit.fingerprint~=ARGV[1] or audit.baseRevision~=base then return {'error','INVALID_RECEIPT'} end
local fields={}
for _,item in ipairs(rows) do fields[#fields+1]='box:'..item.caixa; fields[#fields+1]=cjson.encode(item) end
fields[#fields+1]='__revision';fields[#fields+1]=ARGV[6]
fields[#fields+1]='__source_revision';fields[#fields+1]=base
fields[#fields+1]='__count';fields[#fields+1]=tostring((tonumber(size) or 0)+#rows)
fields[#fields+1]='__receipts';fields[#fields+1]=tostring(receipts+1)
fields[#fields+1]='receipt:'..ARGV[1];fields[#fields+1]=ARGV[5]
-- One atomic Redis command commits the data and idempotent receipt together.
redis.call('HSET',KEYS[2],unpack(fields))
return {'committed',ARGV[5]}
`;
resourceBudget.registerScript(COMMIT_PRIMARY_CAIXAS,args=>{try{return 30+2*JSON.parse(String(args[8])).length;}catch{return 4100;}});
export type PrimarySnapshot={revision:string;sourceRevision:string;items:CaixaBase[]};
export async function primaryMetadata(client:any){
 if(!client)throw fail('REDIS_UNAVAILABLE','Redis indisponível; nenhuma confirmação de gravação.');
 const [revision,count,sourceRevision,receipts]=await client.hmget(PRIMARY_CAIXAS,'__revision','__count','__source_revision','__receipts');
 if(!revision){if(await client.exists(PRIMARY_CAIXAS))throw fail('PRIMARY_INCOMPLETE','Complemento Redis incompleto; conciliação necessária.');return {revision:'',count:0,sourceRevision:''};}
 if(!/^\d+$/.test(count||'')||!sourceRevision||!/^\d+$/.test(receipts||'')||await client.hlen(PRIMARY_CAIXAS)!==Number(count)+Number(receipts)+4)throw fail('PRIMARY_INCOMPLETE','Complemento Redis incompleto; dados preservados.');
 return {revision,count:Number(count),sourceRevision};
}
export async function loadPrimaryCaixas(client:any):Promise<PrimarySnapshot>{
 const before=await primaryMetadata(client);if(!before.revision)return {...before,items:[]};
 const items:CaixaBase[]=[],codes=new Set<string>(),ids=new Set<string>();let cursor='0';
 do{
  const [next,fields]=await client.hscan(PRIMARY_CAIXAS,cursor,'MATCH','box:*','COUNT',256);cursor=next;
  for(let i=0;i<fields.length;i+=2){
   const item=canonical(JSON.parse(fields[i+1]));
   if(fields[i]!=='box:'+item.caixa||codes.has(item.caixa)||ids.has(item.id))throw fail('PRIMARY_INCOMPLETE','Complemento Redis divergente; dados preservados.');
   codes.add(item.caixa);ids.add(item.id);items.push(item);
  }
 }while(cursor!=='0');
 const after=await primaryMetadata(client);
 if(before.revision!==after.revision||before.count!==items.length)throw fail('CONCURRENT_IMPORT','Base Redis atualizada durante a consulta; tente novamente.');
 return {...before,items};
}
export function mergePrimaryCaixas(base:readonly CaixaBase[],overlay:readonly CaixaBase[]){
 const result=new Map(base.map(item=>[item.caixa.trim().toUpperCase(),item]));
 const ids=new Map(base.map(item=>[item.id,item.caixa.trim().toUpperCase()]));
 for(const raw of overlay){const item=canonical(raw),old=result.get(item.caixa);
  if(old&&!sameCaixa(old,item)||ids.has(item.id)&&ids.get(item.id)!==item.caixa)throw fail('CAIXA_CONFLICT','Registro divergente no complemento Redis; dados preservados.',409);
  if(!old){result.set(item.caixa,item);ids.set(item.id,item.caixa);}
 }
 return [...result.values()];
}
export async function commitPrimaryCaixas(client:any,baseRevision:string,expectedRevision:string,rows:CaixaBase[],actorId:string){
 resourceBudget.assertHeavy();
 if(!client)throw fail('REDIS_UNAVAILABLE','Redis indisponível; gravação não confirmada.');
 if(!rows.length)return;
 const items=rows.map(canonical).sort((a,b)=>a.caixa.localeCompare(b.caixa));
 const input=JSON.stringify(items.map(({updatedAt,...item})=>item));
 if(items.length>2000||Buffer.byteLength(input)>1024*1024)throw fail('IMPORT_TOO_LARGE','Divida as caixas novas em lotes de até 2.000 registros e 1 MiB.',400);
 resourceBudget.assertRedisCapacity(Buffer.byteLength(input)*4+items.length*512);
 const fingerprint=createHash('sha256').update(input).digest('hex');
 const revision=randomUUID();
 const audit={version:1,id:revision,fingerprint,actorId,at:new Date().toISOString(),baseRevision,before:expectedRevision,after:revision,items,sync:{state:'pending',destination:'firestore',authorized:false}};
 const result=await client.eval(COMMIT_PRIMARY_CAIXAS,3,PRIMARY_CAIXAS_BASELINE,PRIMARY_CAIXAS,PRIMARY_CAIXAS_JOURNAL,fingerprint,baseRevision,expectedRevision,JSON.stringify(items),JSON.stringify(audit),revision);
 if(!Array.isArray(result)||!['committed','replay'].includes(result[0]))throw fail(result?.[1]||'COMMIT_UNCERTAIN','Inclusão Redis não confirmada. Confira a base antes de repetir.');
 const saved=JSON.parse(result[1]);
 if(saved.fingerprint!==fingerprint||!Array.isArray(saved.items))throw fail('COMMIT_UNCERTAIN','Recibo Redis inválido; confira a base antes de repetir.');
 return {revision:saved.after,items:saved.items as CaixaBase[],replayed:result[0]==='replay'};
}

/** A pre-overlay deployment cannot see new primary-only boxes. Never silently
 * switch authority or discard their journal when someone changes one env flag. */
export async function assertPrimaryModeCompatible(client:any,env:NodeJS.ProcessEnv=process.env,verifyHandoff?:()=>Promise<unknown>){
 if(env.REDIS_PRIMARY_TEMPORARY==='true')return;
 if(!client)throw fail('REDIS_UNAVAILABLE','redis_unavailable');
 if(env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'){
  if(!verifyHandoff)throw fail('MIGRATION_NOT_VERIFIED','migration_not_verified');
  await verifyHandoff();return;
 }
 if(await client.hget(PRIMARY_CAIXAS,'__revision'))throw fail('REDIS_PRIMARY_PENDING_CHANGES','redis_primary_pending_changes');
}
