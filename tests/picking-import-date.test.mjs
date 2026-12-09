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
