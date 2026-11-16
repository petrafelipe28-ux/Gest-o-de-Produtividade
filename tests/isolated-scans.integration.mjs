import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const origin = 'http://127.0.0.1:18382';
const request = (path, method = 'GET', body, cookie) => fetch(origin + path, {
  method, headers:{ Origin:origin, ...(body ? {'Content-Type':'application/json'} : {}), ...(cookie ? {Cookie:cookie} : {}) },
  body:body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(18000)
});
const readiness = await request('/api/ready');
assert.equal(readiness.status, 200, await readiness.text());
const accounts = await Promise.all(Array.from({length:5}, async (_,i) => {
  const profile = {email:`fixture-scan-${i}@example.invalid`, password:'Fixture-password-2026'};
  const login = await request('/api/auth/login','POST',profile);
  assert.equal(login.status, 200, await login.text());
  return login.headers.get('set-cookie').split(';')[0];
}));
const management = await request('/api/auth/login', 'POST', {email:'fixture-manager@example.invalid', password:'Fixture-manager-password'});
assert.equal(management.status, 200, await management.clone().text());
const manager = management.headers.get('set-cookie').split(';')[0];
const asset = await request('/server.cjs');
assert.equal(asset.status, 404);
assert.equal((await request('/server.cjs.map')).status, 404);
const safeBackup = await request('/api/network-storage/download','GET',undefined,manager);
assert.equal(safeBackup.status, 200);
const accountsInBackup = (await safeBackup.json()).supervisores;
assert.equal(accountsInBackup.filter(user => user.email.endsWith('@example.invalid')).length, 8);
assert.ok(accountsInBackup.every(user => !('passwordHash' in user) && !('passwordSalt' in user)));
const sharepoint = await request('/api/sharepoint/config','GET',undefined,manager);
assert.equal((await sharepoint.json()).webhookUrl, '');
const exportStarted = performance.now();
const concurrentExport = (async () => {
  const response = await request('/api/network-storage/download-excel','GET',undefined,manager);
  assert.equal(response.status, 200);
  const body = Buffer.from(await response.arrayBuffer());
  return {body, duration: Math.round(performance.now() - exportStarted)};
})();
const latencies = await Promise.all(accounts.map(async (cookie,i) => {
  const start = performance.now();
  const entries = Array.from({length:10}, (_,j) => ({caixa:String(7000000000+i*10+j), separador_id:'fixture-' + i}));
  const payload = {entries, confirmacaoId:randomUUID()};
  for (const entry of entries) {
    const lookup = await request('/api/caixas_base/' + entry.caixa, 'GET', undefined, cookie);
    assert.equal(lookup.status, 200, await lookup.clone().text());
  }
  const result = await request('/api/lancamentos/batch','POST',payload,cookie);
  assert.equal(result.status, 201, await result.clone().text());
  const reply = await result.json();
  assert.equal(reply.totalInserted, 10);
  const elapsed = Math.round(performance.now() - start);
  const retry = await request('/api/lancamentos/batch','POST',payload,cookie);
  assert.equal(retry.status, 201, await retry.clone().text());
  assert.equal((await retry.json()).replayed, true);
  return elapsed;
}));
console.log('5 synthetic operators, 50 boxes, 5 replayed batches; confirmation times (ms):', latencies);
const cookie = accounts[0];
const ranking = await request('/api/ranking?refresh=true','GET',undefined,cookie);
assert.equal(ranking.status, 200);
assert.equal((await ranking.json()).totalCaixas, 50);
const history = await request('/api/tempos-operacao/historico-bipes','GET',undefined,cookie);
assert.equal(history.status, 200);
const launches = await request('/api/lancamentos?all=true','GET',undefined,cookie);
assert.equal(launches.status, 200);
const launchBody = await launches.json();
const rows = Array.isArray(launchBody) ? launchBody : launchBody.data;
assert.equal(rows.filter(row => /^70000000[0-4][0-9]$/.test(row.caixa)).length, 50);
console.log('Ranking, historical beep report and complete launch list returned after the load test.');

const pause = await request('/api/tempo_ocioso/iniciar','POST',{separador_id:'fixture-operator',tipo:'Almoço',hora_inicio:'13:00:00'},manager);
assert.equal(pause.status, 201, await pause.clone().text());
const ended = await request('/api/tempo_ocioso/finalizar','POST',{id:(await pause.json()).id,hora_fim:'14:07:00'},manager);
assert.equal(ended.status, 200, await ended.clone().text());
assert.equal((await ended.json()).duracao_minutos, 67);
const file = await concurrentExport;
const XLSX = await import('xlsx');
const workbook = XLSX.read(file.body);
console.log('Concurrent Excel duration (ms):', file.duration);
assert.equal(workbook.SheetNames.length, 6);
assert.equal(XLSX.utils.sheet_to_json(workbook.Sheets['Base de Caixas Geral']).length, 30000);
console.log('Manager: 67-minute lunch, protected download, six sheets and 30,000 exported boxes verified.');
const closed = await request('/api/tempos-operacao/encerrar-atividade','POST',{operadorId:'fixture-operator'},manager);
assert.equal(closed.status, 200, await closed.clone().text());
assert.equal((await closed.json()).estado.status, 'encerrado');
const reopened = await request('/api/lancamentos/batch','POST',{confirmacaoId:randomUUID(),entries:[{caixa:'7000000080',separador_id:'fixture-operator'}]},manager);
assert.equal(reopened.status, 201, await reopened.clone().text());
assert.ok((await (await request('/api/tempos-operacao/estados-atividade','GET',undefined,manager)).json()).some(state => state.operadorId==='fixture-operator' && state.status==='ativo'));
const items = await request('/api/produtos/lote','POST',{produtos:[{codigo:'TEST-RUN',validade:'2026-12-31'}]},manager);
assert.equal(items.status,200,await items.clone().text());
const item = (await items.json()).produtos[0];
const edited = await request('/api/produtos/' + item.id,'PUT',{status:'ok'},manager);
assert.equal(edited.status,200,await edited.clone().text());
const stock = await request('/api/produtos?refresh=true','GET',undefined,manager);
assert.ok((await stock.json()).some(p => p.id===item.id && p.status==='ok'));
assert.equal((await request('/api/produtos/'+item.id,'DELETE',undefined,manager)).status,200);
const afterDelete = await request('/api/produtos?refresh=true','GET',undefined,manager);
assert.ok(!(await afterDelete.json()).some(p => p.id===item.id));
console.log('Activity closed and reopened by a new confirmation; product creation, editing, deletion and authoritative reads passed.');

const importCode = 'TEST-IMPORT-JOURNAL';
const imported = await request('/api/caixas_base/import','POST',{rows:[{caixa:importCode,pedido:'TEST-ORDER-JOURNAL',itens:5}]},manager);
assert.equal(imported.status,200,await imported.clone().text());
assert.equal((await imported.json()).inserted,1);
const lookup = await request('/api/caixas_base/'+importCode,'GET',undefined,manager);
assert.equal(lookup.status,200,await lookup.clone().text());
const importedId=(await lookup.json()).caixa.id;
assert.equal((await request('/api/caixas_base/'+importedId,'DELETE',undefined,manager)).status,200);
assert.equal((await request('/api/caixas_base/'+importCode,'GET',undefined,manager)).status,404);
console.log('Import and authorized delete did not resurrect the removed box via the Redis lookup index.');
