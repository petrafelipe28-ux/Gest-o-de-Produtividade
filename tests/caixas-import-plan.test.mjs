import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const result=await build({entryPoints:['server/caixasImportPlan.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {planCaixasImport:plan}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const box={id:'cx_1',caixa:'1',pedido:'123',itens:4,data_captacao:'2026-12-01T00:00:00.000Z',updatedAt:'2026-12-02T00:00:00.000Z',rota:'R'};
const now='2026-12-04T00:00:00.000Z';
test('identical row and missing optional fields do not change date or write',()=>{const r=plan([box],[{caixa:'1',pedido:'123',itens:4}],now);assert.equal(r.skipped,1);assert.equal(r.toSave.length,0);});
test('changed quantity preserves existing date and id',()=>{const r=plan([box],[{caixa:'1',pedido:'123',itens:5}],now);assert.equal(r.updated,1);assert.equal(r.toSave[0].data_captacao,box.data_captacao);assert.equal(r.toSave[0].id,box.id);});
test('repeated new rows are written once',()=>{const row={caixa:'2',pedido:'456',itens:5};const r=plan([box],[row,row],now);assert.equal(r.inserted,1);assert.equal(r.skipped,1);});

test('new box without capture date stays undated and repeat is idempotent',()=>{const row={caixa:'1672211751',pedido:'546759123',itens:10};const r=plan([], [row],now);assert.equal(r.toSave[0].data_captacao,undefined);assert.equal(r.toSave[0].updatedAt,now);assert.equal(plan(r.toSave,[row],now).skipped,1);assert.throws(()=>plan([], [{...row,data_captacao:'invalid'}],now),/Data de captação inválida/);});
