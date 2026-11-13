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
  const profile = {name:`Synthetic scanner ${i}`, email:`${randomUUID()}@example.invalid`, password:'Synthetic-isolated-password', cargo:'Colaborador', role:'supervisor'};
  const register = await request('/api/auth/register','POST',{...profile, confirmPassword:profile.password});
  assert.equal(register.status, 201, await register.text());
  const login = await request('/api/auth/login','POST',profile);
  assert.equal(login.status, 200, await login.text());
  return login.headers.get('set-cookie').split(';')[0];
}));
const latencies = await Promise.all(accounts.map(async (cookie,i) => {
  const start = performance.now();
  const entries = Array.from({length:10}, (_,j) => ({caixa:String(7000000000+i*10+j), separador_id:'fixture-' + i}));
  const payload = {entries, confirmacaoId:randomUUID()};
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
assert.equal((await ranking.json()).totalCaixas, 53);
const history = await request('/api/tempos-operacao/historico-bipes','GET',undefined,cookie);
assert.equal(history.status, 200);
const launches = await request('/api/lancamentos?all=true','GET',undefined,cookie);
assert.equal(launches.status, 200);
const launchBody = await launches.json();
const rows = Array.isArray(launchBody) ? launchBody : launchBody.data;
assert.equal(rows.filter(row => /^70000000[0-4][0-9]$/.test(row.caixa)).length, 50);
console.log('Ranking, historical beep report and complete launch list returned after the load test.');

const management = await request('/api/auth/login', 'POST', {email:'fixture-manager@example.invalid', password:'Fixture-manager-password'});
assert.equal(management.status, 200, await management.clone().text());
const manager = management.headers.get('set-cookie').split(';')[0];
const pause = await request('/api/tempo_ocioso/iniciar','POST',{separador_id:'fixture-operator',tipo:'Almoço',hora_inicio:'13:00:00'},manager);
assert.equal(pause.status, 201, await pause.clone().text());
const ended = await request('/api/tempo_ocioso/finalizar','POST',{id:(await pause.json()).id,hora_fim:'14:07:00'},manager);
assert.equal(ended.status, 200, await ended.clone().text());
assert.equal((await ended.json()).duracao_minutos, 67);
const file = await request('/api/network-storage/download-excel','GET',undefined,manager);
assert.equal(file.status, 200);
const XLSX = await import('xlsx');
const workbook = XLSX.read(Buffer.from(await file.arrayBuffer()));
assert.equal(workbook.SheetNames.length, 6);
assert.equal(XLSX.utils.sheet_to_json(workbook.Sheets['Base de Caixas Geral']).length, 25000);
console.log('Manager: 67-minute lunch, protected download, six sheets and 25,000 exported boxes verified.');
