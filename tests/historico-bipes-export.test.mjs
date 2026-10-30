import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import * as XLSX from 'xlsx';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const source = readFileSync('src/components/TempoOciosoView.tsx', 'utf8');
const start = source.indexOf('  const handleExportHistoricoBipesExcel =');
const end = source.indexOf('  // Calculate elapsed time info', start);
const handler = transformSync(source.slice(start, end), { loader: 'ts', target: 'es2022' }).code;
const report = { periodo:'personalizado', periodoLabel:'Período Personalizado', dataInicio:'2026-10-01', dataFim:'2026-10-29' };
const separator = (changes = {}) => ({ operadorId:'s1', nomeOperador:'Bruno Henrique',
  totalLotes:2, totalCaixas:5, totalItens:40, totalIntervalosValidos:1,
  mediaIntervaloFormatada:'3 min', diasComAtividade:2, intervalos:[],
  totalTempoEntreBipesFormatado:'60 min', totalPausasDescontadasFormatado:'30 min', tempoAtivoTotalFormatado:'30 min',
  lotesConfirmados:[{id:'lot-2',confirmadoEm:'2026-10-29T13:00:00Z',quantidadePicklists:3,totalItens:20,maiorItens:13,menorItens:3},
    {id:'lot-1',confirmadoEm:'2026-10-28T13:00:00Z',quantidadePicklists:2,totalItens:20,maiorItens:15,menorItens:5}],
  ...changes });
const interval = (data, anterior, seguinte) => ({data, horarioBipeAnterior:anterior, horarioBipeSeguinte:seguinte});

function exportHistory(separators, metadata = report) {
  let workbook, filename, alert;
  vm.runInNewContext(handler + '\nhandleExportHistoricoBipesExcel();', {
    XLSX: { ...XLSX, writeFile: (wb, name) => { workbook = wb; filename = name; } },
    filteredSeparadoresBipes:separators, relatorioBipes:metadata, todayStr:'2026-10-29',
    formatNormalName: name => name, alert: message => { alert = message; }
  });
  // Validate an actual XLSX serialization and read-back, not only a mocked row list.
  return { workbook: workbook && XLSX.read(XLSX.write(workbook, {type:'buffer',bookType:'xlsx'}), {type:'buffer'}), filename, alert };
}
const rows = (wb, name) => XLSX.utils.sheet_to_json(wb.Sheets[name], {defval:'—'});
const headers = (wb, name) => XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1})[0];

test('Excel has exactly the two requested sheets and all retained summary fields', () => {
  const {workbook:wb, filename} = exportHistory([separator()]);
  assert.deepEqual(wb.SheetNames, ['Resumo por Separador','Picklists por Lote']);
  assert.deepEqual(headers(wb,'Resumo por Separador'), ['Nº','Separador','Lotes Bipados','Caixas Processadas',
    'Itens Processados','Intervalos Registrados','Ritmo Médio entre Bipes','Horário do Último Bipe',
    'Horário do Bipe Seguinte','Dias com Atividade','Período Consultado','Data Início','Data Fim','Maior Picklist','Menor Picklist']);
  const [r] = rows(wb,'Resumo por Separador');
  assert.equal(r['Caixas Processadas'],5); assert.equal(r['Itens Processados'],40);
  assert.equal(r['Intervalos Registrados'],1); assert.equal(r['Ritmo Médio entre Bipes'],'3 min');
  assert.equal(r['Data Início'],report.dataInicio); assert.equal(r['Data Fim'],report.dataFim);
  assert.equal(r['Período Consultado'],report.periodoLabel);
  assert.equal(r['Maior Picklist'],15); assert.equal(r['Menor Picklist'],3);
  assert.equal(filename,'HISTORICO_BIPES_personalizado_2026-10-29.xlsx');
});
test('latest interval is selected by date and following time, not array order or time alone', () => {
  const s = separator({intervalos:[interval('2026-10-29','09:10:00','09:20:00'),
    interval('2026-10-28','22:00:00','23:00:00'), interval('2026-10-29','08:00:00','09:00:00')]});
  const before = JSON.stringify(s);
  const [r] = rows(exportHistory([s]).workbook,'Resumo por Separador');
  assert.equal(r['Horário do Último Bipe'],'09:10:00');
  assert.equal(r['Horário do Bipe Seguinte'],'09:20:00');
  assert.equal(JSON.stringify(s),before);
});
test('missing hours stay empty markers without mixing times from different intervals', () => {
  const [r] = rows(exportHistory([separator({intervalos:[interval('2026-10-28','08:00:00','09:00:00'),
    interval('2026-10-29','10:00:00',undefined)]})]).workbook,'Resumo por Separador');
  assert.equal(r['Horário do Último Bipe'],'10:00:00');
  assert.equal(r['Horário do Bipe Seguinte'],'—');
  const [empty] = rows(exportHistory([separator()]).workbook,'Resumo por Separador');
  assert.equal(empty['Horário do Último Bipe'],'—'); assert.equal(empty['Horário do Bipe Seguinte'],'—');
});
test('invalid hour is not fabricated as a real beep', () => {
  const [r] = rows(exportHistory([separator({intervalos:[interval('2026-10-29','—','27:99:00')]})]).workbook,'Resumo por Separador');
  assert.equal(r['Horário do Último Bipe'],'—'); assert.equal(r['Horário do Bipe Seguinte'],'—');
});
test('picklist sheet keeps each real lot, quantities, total and extrema without recalculation', () => {
  const {workbook:wb} = exportHistory([separator()]);
  assert.deepEqual(headers(wb,'Picklists por Lote'),['Separador','Lote Confirmado (ID)','Data da Confirmação',
    'Quantidade de Picklists','Total de Itens do Lote','Média de Itens por Picklist','Maior Picklist (Itens)','Menor Picklist (Itens)']);
  const exported = rows(wb,'Picklists por Lote');
  assert.equal(exported.length,2);
  assert.equal(exported[0]['Total de Itens do Lote'],20); assert.equal(exported[0]['Média de Itens por Picklist'],6.67);
  assert.equal(exported[0]['Lote Confirmado (ID)'],'lot-2');
  assert.equal(exported[1]['Maior Picklist (Itens)'],15);
  assert.equal(exported[0]['Quantidade de Picklists'],3);
});
test('empty picklist sheet still has eight headers; missing totals are not invented', () => {
  const {workbook:wb} = exportHistory([separator({lotesConfirmados:[]})]);
  assert.equal(wb.SheetNames.length,2); assert.equal(headers(wb,'Picklists por Lote').length,8);
  assert.equal(rows(wb,'Picklists por Lote').length,0);
  const [r] = rows(exportHistory([separator({lotesConfirmados:[{id:'old',confirmadoEm:'2026-10-29',quantidadePicklists:1,maiorItens:4,menorItens:4}]})]).workbook,'Picklists por Lote');
  assert.equal(r['Total de Itens do Lote'],'—');
});
test('export respects already-filtered separators and refuses empty report', () => {
  const {workbook:wb} = exportHistory([separator({nomeOperador:'Selecionado'})]);
  assert.deepEqual(rows(wb,'Resumo por Separador').map(r=>r.Separador),['Selecionado']);
  const empty = exportHistory([]); assert.equal(empty.workbook,undefined); assert.ok(empty.alert);
});

const uiStart = source.indexOf('                          {/* Detalhamento Expandido dos Intervalos do Separador */}');
const uiEnd = source.indexOf('                        </React.Fragment>',uiStart);
const uiCode = transformSync(`const History = ({sep, isExpanded = true}) => (<table><tbody>${source.slice(uiStart,uiEnd)}</tbody></table>);`, {loader:'tsx',jsx:'transform'}).code;
const History = vm.runInNewContext(uiCode+'\nHistory;', { React, formatNormalName: name => name, CheckCircle2:()=>null, AlertCircle:()=>null });
test('restored UI keeps latest-lot cards and collapsible rows for every lot, without ID selector', () => {
  const s = separator(); s.ultimoLoteConfirmado = s.lotesConfirmados[0];
  const html = renderToStaticMarkup(React.createElement(History,{sep:s}));
  assert.match(html,/Histórico de lotes do período \(2\)/);
  assert.match(html,/<details[^>]*open/);
  assert.match(html,/Maior picklist/); assert.match(html,/Menor picklist/);
  assert.match(html,/13/); assert.match(html,/Total de itens/); assert.match(html,/Média por picklist/); assert.match(html,/6,67/); assert.match(html,/>20</); assert.match(html,/>10</);
  assert.doesNotMatch(html,/<select|lot-1|lot-2/);
});
test('restored UI keeps honest empty state for older records with no lot association', () => {
  const html = renderToStaticMarkup(React.createElement(History,{sep:separator({lotesConfirmados:[]})}));
  assert.match(html,/Disponível nas novas confirmações/);
  assert.match(html,/Nenhum intervalo encontrado/);
  assert.match(html,/<details/); assert.match(html,/Histórico de lotes do período \(0\)/); assert.match(html,/Média por picklist/); assert.match(html,/Nenhum lote confirmado/);
});

const csvStart = source.indexOf('  const handleExportHistoricoBipesCsv =');
const csvEnd = source.indexOf('  // Export table Monitoramento', csvStart);
const csvHandler = transformSync(source.slice(csvStart,csvEnd), {loader:'ts'}).code;
test('lot CSV exports every filtered lot, matching Excel values and decimal comma', async () => {
  let exported; const states=[];
  const context={isExportingBipesCsv:false,relatorioBipes:report,filteredSeparadoresBipes:[separator()],
    setIsExportingBipesCsv:v=>states.push(v),currentSupervisor:null,todayStr:'2026-10-29',
    formatNormalName:n=>n,exportCsvFile:(headers,rows,filename)=>{exported={headers,rows,filename}},alert:()=>{throw Error('Unexpected alert')}};
  await vm.runInNewContext(csvHandler+'\nhandleExportHistoricoBipesCsv(true);',context);
  assert.equal(exported.rows.length,2); assert.equal(exported.headers.length,8);
  assert.equal(exported.rows[0][5],'6,67'); assert.equal(exported.rows[0][6],13); assert.equal(exported.rows[0][7],3);
  assert.equal(exported.filename,'picklists_por_lote_2026-10-01_a_2026-10-29.csv');
  assert.deepEqual(states,[true,false]);
});
test('lot CSV preserves missing values and prevents division by zero', async () => {
  let rows;
  await vm.runInNewContext(csvHandler+'\nhandleExportHistoricoBipesCsv(true);',{
    isExportingBipesCsv:false,relatorioBipes:report,filteredSeparadoresBipes:[separator({lotesConfirmados:[{id:'x',quantidadePicklists:0,totalItens:20}]})],
    setIsExportingBipesCsv:()=>{},currentSupervisor:null,todayStr:'2026-10-29',formatNormalName:n=>n,
    exportCsvFile:(h,r)=>{rows=r},alert:()=>{}});
  assert.equal(rows[0][5],'—'); assert.equal(rows[0][6],'—');
});
