import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
async function load(path){const code=(await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))}
const {parsePickingImport,parsePickingDate}=await load('src/utils/parsePickingImport.ts');
const {declaredPicking0712,borgesBoxes,isPickingProductionDateCorrection}=await load('src/utils/declaredPicking0912.ts');
test('datas retroativas, zero, nome composto, linha incompleta e datas diferentes',()=>{
 const result=parsePickingImport('Caixa\tPedido\tColaborador\tData\n1669036812\t545950928\tBRUNO HENRIQUE\t07/12/2026\n| 1669092518 | 0 | GABRIEL BORGES | |\n| 1669094146 | 0 | GABRIEL BORGES | |\n| | | CLAUDIA VALERIA | |\n1669094138 545950929 GABRIEL BORGES 08/12/2026','2026-12-07','2026-12-09');
 assert.deepEqual(result.errors,[]);assert.equal(result.rows.length,4);assert.equal(result.skipped,1);assert.equal(result.rows[1].pedido,'');assert.equal(result.rows[2].day,'2026-12-07');assert.equal(result.rows[3].day,'2026-12-08');assert.equal(parsePickingDate('31/02/2026'),null);
 assert.equal(parsePickingImport('1669092518;0;GABRIEL BORGES;10/12/2026','2026-12-07','2026-12-09').errors.length,1);
});
test('controle informado: 440/2888, só complementos exatos de Borges acrescentam materiais',()=>{
 assert.equal(borgesBoxes.length,40);assert.equal(new Set(borgesBoxes).size,40);
 const initial=declaredPicking0712([]);assert.equal(initial.totalPedidos,440);assert.equal(initial.totalMaterials,2888);
 const row={caixa:borgesBoxes[0],pedido:'545950928',data:'2026-12-09T03:00:00Z',separador_nome:'GABRIEL BORGES',itens:7,pedidoPendente:false};
 assert.equal(declaredPicking0712([row]).totalMaterials,2895);assert.equal(declaredPicking0712([row]).totalPedidos,440);
 assert.equal(declaredPicking0712([{...row,pedidoPendente:true}]).totalMaterials,2888);
 assert.equal(declaredPicking0712([row,row]).totalMaterials,2888);
 assert.equal(declaredPicking0712([row,{...row,caixa:borgesBoxes[1]}]).totalMaterials,2888);
 assert.equal(declaredPicking0712([{...row,data:'2026-12-08T03:00:00Z'}]).totalMaterials,2888);
 assert.equal(declaredPicking0712([{...row,separador_nome:'OUTRO'}]).totalMaterials,2888);
});
const source=readFileSync('server/lancamentosContingencia.ts','utf8');
const start=source.indexOf('export async function reconciliarDiarioPicking(');
const pre=source.slice(source.indexOf('export const JOURNAL'),source.indexOf('export async function readContingencia')).replace("const c = getRedisClient();","const c = redis;");
const lua=source.slice(source.indexOf('const RECONCILE_673 ='),source.indexOf('export async function reconciliarDiario673'));
const code=`import {resourceBudget} from './server/resourceBudgetManager';import {createHash} from 'node:crypto';import {caixaAliases} from './server/caixaLookupIndex';import {isBorgesDateCorrection,isPickingProductionDateCorrection} from './src/utils/declaredPicking0912';import type {Lancamento,TempoOperacao} from './src/types';const firebasePrimaryTarget=()=>false;let redis:any;export function configure(c:any){redis=c};${pre}\n${lua}\n${source.slice(start)}`;
const compiled=(await build({stdin:{contents:code,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'legacy-gateway-must-not-run',setup(b){b.onResolve({filter:/^\.\/firestorePickingJournal$/},()=>({path:'gateway',namespace:'legacy-only'}));b.onLoad({filter:/.*/,namespace:'legacy-only'},()=>({loader:'js',contents:'export function commitFirestorePicking(){throw Error("Unexpected Firebase migration path")};export function recoverFirestorePicking(){throw Error("Unexpected Firebase migration path")};'}));}}]})).outputFiles[0].text;
const {reconciliarDiarioPicking,recoverPickingCompletions,configure}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const {caixaAliases}=await load('server/caixaLookupIndex.ts');
function fake(){
 const fields=new Map([['__revision','1']]);let conflict=false;
 const c={hget:async(_j,k)=>fields.get(k)||null,hmget:async(_j,...keys)=>keys.map(k=>fields.get(k)||null),eval:async(_script,_n,_key,changesRaw,aliasesRaw,auditKey,auditValue,rev)=>{
  const changes=JSON.parse(changesRaw),aliases=JSON.parse(aliasesRaw);
  if(conflict||fields.has(auditKey)||fields.get('__revision')!==rev||changes.some(v=>(fields.get(v.field)||'')!==v.old)||aliases.some(v=>(fields.get(v.key)||'')!==v.old))throw Error('CAS conflict');
  for(const v of changes)fields.set(v.field,v.next);for(const v of aliases)fields.set(v.key,v.owner);fields.set(auditKey,auditValue);fields.set('__revision',String(Number(rev)+1));return 1;
 }};
 configure(c);return {fields,setConflict:()=>conflict=true};
}
const row={id:'existing',caixa:'1669092518',pedido:'',data:'2026-12-07T03:00:00.000Z',separador_id:'borges',separador_nome:'GABRIEL BORGES',itens:0,pedidoPendente:true};
const digest=r=>createHash('sha256').update(JSON.stringify([r.fingerprint,r.rows,r.tempos,r.response])).digest('hex');
function seed(f){const receipt={fingerprint:'original',rows:[row],tempos:[],response:{lancamentos:[row],totalInserted:1}};f.fields.set('r:original',JSON.stringify(receipt));for(const key of caixaAliases(row.caixa))f.fields.set('a:'+key,'r:original');return receipt}
test('complemento atômico mantém ID e data, reserva pedido, suporta confirmação posterior',async()=>{
 const f=fake(),original=seed(f);
 const pending={...row,pedido:'545950928'};
 await reconciliarDiarioPicking({id:'first',fingerprint:'first'},[],[{original:row,next:pending}],{});
 let saved=JSON.parse(f.fields.get('r:original'));assert.deepEqual(saved.rows,[pending]);assert.equal(saved.pickingCompletions[0].previousDigest,digest(original));
 for(const key of caixaAliases(pending.pedido))assert.equal(f.fields.get('a:'+key),'r:original');
 const confirmed={...pending,pedidoPendente:false,itens:7};
 await reconciliarDiarioPicking({id:'second',fingerprint:'second'},[],[{original:pending,next:confirmed}],{});
 saved=JSON.parse(f.fields.get('r:original'));assert.deepEqual(saved.rows,[confirmed]);assert.equal(saved.pickingCompletions.length,2);
 assert.equal([...f.fields.keys()].filter(k=>k.startsWith('r:')).length,1);
});
test('conflito de pedido, colaborador e CAS não alteram recibo original',async()=>{
 const f=fake(),original=seed(f);f.fields.set('a:'+caixaAliases('545950928')[0],'r:other');
 await assert.rejects(reconciliarDiarioPicking({id:'conflict',fingerprint:'x'},[],[{original:row,next:{...row,pedido:'545950928',itens:7,pedidoPendente:false}}],{}),/Conflito/);
 await assert.rejects(reconciliarDiarioPicking({id:'other',fingerprint:'y'},[],[{original:row,next:{...row,pedido:'545950929',separador_id:'outro'}}],{}),/divergente/);
 f.setConflict();await assert.rejects(reconciliarDiarioPicking({id:'cas',fingerprint:'z'},[],[{original:row,next:{...row,pedido:'545950929',itens:7,pedidoPendente:false}}],{}),/CAS/);
 assert.deepEqual(JSON.parse(f.fields.get('r:original')),original);
});

test('corrige apenas a data das caixas provisórias autorizadas do Gabriel e preserva o ID',async()=>{
 const f=fake(),original={...row,data:'2026-12-09T03:00:00.000Z',pickingSemHorario:true};
 seed(f);const receipt=JSON.parse(f.fields.get('r:original'));receipt.rows=[original];receipt.response.lancamentos=[original];f.fields.set('r:original',JSON.stringify(receipt));
 const next={...original,data:'2026-12-07T03:00:00.000Z'};
 await assert.rejects(reconciliarDiarioPicking({id:'bad-day',fingerprint:'x'},[],[{original,next:{...next,data:'2026-12-06T03:00:00.000Z'}}],{}),/divergente/);
 await reconciliarDiarioPicking({id:'date-only',fingerprint:'date'},[],[{original,next}],{});
 let saved=JSON.parse(f.fields.get('r:original'));assert.deepEqual(saved.rows,[next]);assert.equal(saved.pickingCompletions[0].previousDigest,digest(receipt));
 await reconciliarDiarioPicking({id:'after-date',fingerprint:'after'},[],[{original:next,next:{...next,pedido:'545950928',itens:7,pedidoPendente:false}}],{});
 saved=JSON.parse(f.fields.get('r:original'));assert.equal(saved.rows[0].id,original.id);assert.equal(saved.rows[0].data,next.data);assert.equal(saved.rows[0].itens,7);assert.equal([...f.fields.keys()].filter(k=>k.startsWith('r:')).length,1);
});

test('captação antiga não define data de produção; preserva a coluna original',()=>{
 const result=parsePickingImport('1669036812\t545950928\tBRUNO HENRIQUE\t07/12/2026','2026-12-09','2026-12-09');
 assert.deepEqual(result.errors,[]);assert.equal(result.rows[0].captureDay,'2026-12-07');
});
test('correção autorizada da produção mantém identidade, materiais e confirmação; não move bipagem real',async()=>{
 const f=fake(),old={...row,caixa:'1669036812',pedido:'545950928',separador_id:'bruno',separador_nome:'BRUNO HENRIQUE',itens:8,pedidoPendente:false,pickingSemHorario:true,createdAt:'2026-12-09T13:40:00.000Z'};
 const next={...old,data:'2026-12-09T03:00:00.000Z',dataCaptacao:'2026-12-07'};
 const receipt={fingerprint:'old',rows:[old],tempos:[],response:{lancamentos:[old],totalInserted:1}};
 const field='r:picking_original';f.fields.set(field,JSON.stringify(receipt));for(const key of [...caixaAliases(old.caixa),...caixaAliases(old.pedido)])f.fields.set('a:'+key,field);
 assert.equal(isPickingProductionDateCorrection(old,next.data,next.dataCaptacao),true);
 assert.equal(isPickingProductionDateCorrection({...old,pickingSemHorario:false},next.data,next.dataCaptacao),false);
 assert.equal(isPickingProductionDateCorrection({...old,createdAt:'2026-12-07T13:40:00Z'},next.data,next.dataCaptacao),false);
 assert.equal(isPickingProductionDateCorrection({...old,loteConfirmacaoId:'real'},next.data,next.dataCaptacao),false);
 await assert.rejects(reconciliarDiarioPicking({id:'bad-material',fingerprint:'bad'},[],[{original:old,next:{...next,itens:20}}],{}),/divergente/);
 await reconciliarDiarioPicking({id:'today',fingerprint:'today'},[],[{original:old,next}],{});
 const saved=JSON.parse(f.fields.get(field));assert.deepEqual(saved.rows,[next]);assert.equal(saved.pickingCompletions[0].previousDigest,digest(receipt));assert.equal([...f.fields.keys()].filter(k=>k.startsWith('r:')).length,1);
});

test('recovery reads only an exact audited completion after uncertain response',async()=>{
 const f=fake();seed(f);
 const next={...row,pedido:'545950928',itens:7,pedidoPendente:false};
 assert.deepEqual(await recoverPickingCompletions([{original:row,next}]),[]);
 await reconciliarDiarioPicking({id:'auto',fingerprint:'auto'},[],[{original:row,next}],{});
 assert.deepEqual(await recoverPickingCompletions([{original:row,next}]),[next]);
 assert.deepEqual(await recoverPickingCompletions([{original:row,next:{...next,itens:9}}]),[]);
 assert.deepEqual(await recoverPickingCompletions([{original:{...row,separador_id:'outro'},next}]),[]);
});
