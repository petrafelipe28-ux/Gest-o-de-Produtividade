import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/opt/codex/cua_node/lib/node_modules/playwright');
const origin = 'http://127.0.0.1:18382';
const email = `fixture-${Date.now()}@example.invalid`;
const password = 'Fixture-password-2026';
const registered = await fetch(origin + '/api/auth/register', {
  method:'POST', headers:{ Origin:origin, 'Content-Type':'application/json' },
  body:JSON.stringify({name:'Operador Sintético', email, password, confirmPassword:password, cargo:'Colaborador', role:'supervisor', turno:'Manhã'})
});
assert.equal(registered.status, 201, await registered.text());
const api = (path, method = 'GET', data, cookie) => fetch(origin + path, {
  method, headers: { Origin:origin, ...(data ? {'Content-Type':'application/json'} : {}), ...(cookie ? {Cookie:cookie} : {}) },
  body: data ? JSON.stringify(data) : undefined
});
const loginHttp = await api('/api/auth/login', 'POST', {email,password});
assert.equal(loginHttp.status, 200, await loginHttp.text());
const cookieHeader = loginHttp.headers.get('set-cookie');
assert.match(cookieHeader, /HttpOnly/i);
assert.match(cookieHeader, /SameSite=Strict/i);
const cookie = cookieHeader.split(';')[0];
const identity = await api('/api/auth/session', 'GET', undefined, cookie);
assert.equal(identity.status, 200);
const returned = await identity.json();
assert.equal(returned.email, email);
assert.ok(!('passwordHash' in returned) && !('passwordSalt' in returned));
assert.equal((await api('/api/network-storage/download', 'GET', undefined, cookie)).status, 403);
assert.equal((await api('/api/auth/logout', 'POST', undefined, cookie)).status, 200);
assert.equal((await api('/api/auth/session', 'GET', undefined, cookie)).status, 401);
console.log('HTTP + Firestore emulator + Redis: login, cookie, session, admin denial and revocation passed.');
if (process.env.HTTP_ONLY === '1') process.exit(0);
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox', ...(process.env.CHROMIUM_SINGLE_PROCESS === '1' ? ['--single-process', '--disable-gpu', '--disable-software-rasterizer'] : [])] });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByPlaceholder('seu.email@cdlog.com').fill(email, { timeout:15000 });
  await page.getByPlaceholder('Digite sua senha...').fill(password);
  const login = page.waitForResponse(res => res.url().endsWith('/api/auth/login') && res.request().method()==='POST');
  await page.getByRole('button',{name:'Entrar no Sistema', exact:true}).last().click();
  assert.equal((await login).status(), 200);
  assert.ok((await context.cookies()).some(cookie => cookie.httpOnly && cookie.sameSite === 'Strict'));
  const browserFetch = (path, method = 'GET') => page.evaluate(async ([path, method]) => {
    const reply = await fetch(path, {method});
    return {status:reply.status, body:await reply.json()};
  }, [path, method]);
  const who = await browserFetch('/api/auth/session');
  assert.equal(who.status, 200);
  const profile = who.body;
  assert.equal(profile.email, email);
  assert.ok(!('passwordHash' in profile) && !('passwordSalt' in profile));
  const restored = page.waitForResponse(res => res.url().endsWith('/api/auth/session'));
  await page.reload();
  assert.equal((await restored).status(), 200);
  assert.equal((await browserFetch('/api/network-storage/download')).status, 403);
  const nextEmail = `second-${email}`;
  const nextAccount = await api('/api/auth/register','POST',{name:'Segundo Operador Sintético',email:nextEmail,password,confirmPassword:password,cargo:'Colaborador',role:'supervisor'});
  assert.equal(nextAccount.status, 201);
  await page.getByTitle('Operador Sintético - Clique para opções').click();
  await page.getByRole('button', {name:'Entrar com E-mail',exact:true}).click();
  await page.getByPlaceholder('seu.email@cdlog.com').fill(nextEmail);
  await page.getByPlaceholder('Digite sua senha...').fill(password);
  const switched = page.waitForResponse(res => res.url().endsWith('/api/auth/login') && res.request().method()==='POST');
  await page.getByRole('button',{name:'Entrar no Sistema',exact:true}).last().click();
  assert.equal((await switched).status(), 200);
  assert.equal((await browserFetch('/api/auth/session')).body.email, nextEmail);
  await page.getByTitle('Segundo Operador Sintético - Clique para opções').click();
  const logoutResponse = page.waitForResponse(res => res.url().endsWith('/api/auth/logout') && res.request().method()==='POST');
  await page.getByRole('button', {name:'Sair da Conta',exact:true}).click();
  assert.equal((await logoutResponse).status(), 200);
  assert.equal((await browserFetch('/api/auth/session')).status, 401);
  await page.reload();
  await page.getByPlaceholder('seu.email@cdlog.com').waitFor({timeout:12000});
  await page.getByPlaceholder('seu.email@cdlog.com').fill(email);
  await page.getByPlaceholder('Digite sua senha...').fill(password);
  const relogin = page.waitForResponse(res => res.url().endsWith('/api/auth/login') && res.request().method()==='POST');
  await page.getByRole('button',{name:'Entrar no Sistema', exact:true}).last().click();
  assert.equal((await relogin).status(), 200);
  await page.getByRole('button', {name:/Ranking/}).first().click();
  await page.getByText('Ranking de Produtividade', {exact:true}).first().waitFor();
  console.log('Chromium: login, cookie, reload, admin denial, account switch, UI logout, re-login and ranking passed.');
} finally { await browser.close(); }
