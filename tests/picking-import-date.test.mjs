import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['src/utils/parsePickingImport.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {parsePickingImport:parse,normalizePickingDate:date}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
test('arquivo com 440 registros: 399 completos e 41 pendentes, sem assumir data ausente',()=>{
 const rows=[];
 for(let i=0;i<399;i++)rows.push('| '+String(1669036812+i)+' | '+String(545950928+i)+' | BRUNO HENRIQUE | 07/12/2026 |');
 rows.splice(1,0,'| ---------- | --------- | --------------- | ---------- |');
 for(let i=0;i<40;i++)rows.push('| '+String(1669092518+i)+' | 0 | GABRIEL BORGES |   |');
 rows.push('|   |   | CLAUDIA VALERIA |   |');
 const parsed=parse(rows.join('\n'),'2026-12-09');
 assert.equal(parsed.rows.length,399);assert.equal(parsed.pending.length,41);assert.equal(parsed.errors.length,0);assert.ok(parsed.rows.every(r=>r.day==='2026-12-07'));
});
test('TSV, CSV, semicolon, spaces, markdown and original three columns',()=>{
 for(const separator of ['\t',',',';',' ']){
  const a=parse(['1669036812','545950928','BRUNO HENRIQUE','07/12/2026'].join(separator),'2026-12-09');
  assert.equal(a.errors.length,0);assert.equal(a.rows[0].day,'2026-12-07');assert.equal(a.rows[0].name,'BRUNO HENRIQUE');
 }
 const b=parse('1669036812\t545950928\tCONDE','2026-12-09');
 assert.equal(b.rows[0].day,'2026-12-09');assert.equal(b.rows[0].name,'LUCAS CONDE');
 assert.equal(parse('1669036812\t545950928\tBRUNO HENRIQUE\t','2026-12-09').pending.length,1);
});
test('validates real dates and refuses future dates and date conflicts',()=>{
 assert.equal(date('29/02/2024'),'2024-02-29');assert.equal(date('29/02/2026'),undefined);assert.equal(date('31/04/2026'),undefined);
 const row='1669036812\t545950928\tBRUNO HENRIQUE\t';
 assert.equal(parse(row+'10/12/2026','2026-12-09').errors.length,1);
 assert.equal(parse(row+'07/12/2026\n'+row+'08/12/2026','2026-12-09').errors.length,1);
 assert.equal(parse(row+'07/12/2026\n'+row+'07/12/2026','2026-12-09').duplicates,1);
});

import {readFileSync} from 'node:fs';
const source=readFileSync('server/db.ts','utf8');
const start=source.indexOf('async importarPickingAdministrativo('),end=source.indexOf('  public async importarLoteContingencia(',start);
assert.ok(start>=0&&end>start);
const method=source.slice(start,end);
const isolated=await build({stdin:{contents:`
import {normalizePickingDate} from './src/utils/parsePickingImport';
import {randomUUID,createHash} from 'node:crypto';
const getSaoPauloDateStr=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
const normalizePickingName=s=>s.trim().toUpperCase();
const areCodesMatching=(a,b)=>!!a&&a===b;
const confirmationIdentity=(_kind,payload,id)=>({payload,id});
const receipts=new Map();
const readContingencia=async id=>receipts.get(id.id);
const commitContingencia=async(id,rows,response,tempos)=>{const receipt={rows,response,tempos};receipts.set(id.id,receipt);return receipt};
export class Fixture{
 data={lancamentos:[],separadores:[{id:'a',nome:'BRUNO HENRIQUE',ativo:true}]};
 caixasBaseStatus={ready:true};pendingLancamentosCount=0;
 contingenciaAtiva=()=>true;runLancamentosWrite=fn=>fn();
 launchIndex={candidates:rows=>rows};
 findCaixaByCodeSync=()=>({caixa:'1669036812',pedido:'545950928',itens:6});
 findDuplicateLancamento=()=>undefined;
 publishConfirmedLancamentos=async(rows,tempos)=>{if(tempos.length)throw Error('horários artificiais');this.data.lancamentos.push(...rows)};
 ${method}
}
`,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {Fixture}=await import('data:text/javascript;base64,'+Buffer.from(isolated.outputFiles[0].text).toString('base64'));
test('servidor aceita data retroativa, mantém data real da gravação e não cria registro de tempo; reenvio é idempotente',async()=>{
 const f=new Fixture(), actor={name:'Gestor',email:'gestor@example.invalid'};
 const input={day:'2026-12-07',rows:[{caixa:'1669036812',pedido:'545950928',name:'BRUNO HENRIQUE'}]};
 const a=await f.importarPickingAdministrativo(input,actor);
 assert.equal(a.totalInserted,1);assert.equal(a.lancamentos[0].data,'2026-12-07T03:00:00.000Z');
 assert.match(a.lancamentos[0].observacoes,/sem horário informado/);
 assert.equal(a.lancamentos[0].itens,6);assert.equal(a.lancamentos[0].loteConfirmacaoId,undefined);
 const again=await f.importarPickingAdministrativo(input,actor);
 assert.equal(again.replayed,true);assert.equal(f.data.lancamentos.length,1);
 await assert.rejects(f.importarPickingAdministrativo({...input,day:'2026-12-06'},actor),/divergente/);
 await assert.rejects(f.importarPickingAdministrativo({...input,day:'2099-01-01'},actor),/data operacional/);
 await assert.rejects(f.importarPickingAdministrativo({...input,day:'2026-02-30'},actor),/data operacional/);
});
