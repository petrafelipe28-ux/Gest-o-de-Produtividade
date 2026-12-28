import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const code=(await build({entryPoints:['server/securityMiddleware.ts'],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text;
const {createSecurity,routeLevel}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function fixture(){const records=new Map();const user={id:'s1',name:'Teste',email:'teste@example.invalid',cargo:'Operador',role:'colaborador',passwordHash:'test',passwordSalt:'salt'};const redis={get:async k=>records.get(k)||null,set:async(k,v,...args)=>{if(args.includes('XX')&&!records.has(k))return null;records.set(k,v);return 'OK';},del:async k=>records.delete(k),eval:async()=>1};const security=createSecurity({redis:()=>redis,findUser:id=>id===user.id?user:undefined,secret:'synthetic-secret-long-enough-for-test',origin:'https://isolated.invalid',production:true});return {security,user};}
async function call(security,overrides={}){const req={method:'GET',path:'/lancamentos',headers:{},body:{},query:{},socket:{remoteAddress:'127.0.0.1'},...overrides};const res={code:200,headers:{},status(n){this.code=n;return this;},json(v){this.body=v;return this;},setHeader(k,v){this.headers[k]=v;},once(){}};let passed=false;await security.middleware(req,res,()=>{passed=true;});return {req,res,passed};}
test('anonymous data reads fail closed; ready stays public',async()=>{const {security}=fixture();assert.equal((await call(security)).res.code,401);assert.equal((await call(security,{path:'/ready'})).passed,true);});
test('session actor replaces forged client identity',async()=>{const {security,user}=fixture(),token=await security.sessions.issue(user);const r=await call(security,{headers:{cookie:'cd_session='+token,'x-user-email':'forged'},query:{user_email:'forged'}});assert.equal(r.passed,true);assert.equal(r.req.query.user_email,user.email);assert.equal(r.req.headers['x-user-email'],user.email);});
test('cross-origin writes and insufficient roles are rejected',async()=>{const {security,user}=fixture(),token=await security.sessions.issue(user);assert.equal((await call(security,{method:'POST',headers:{cookie:'cd_session='+token,origin:'https://foreign.invalid'}})).res.code,403);assert.equal((await call(security,{method:'POST',path:'/cache/flush',headers:{cookie:'cd_session='+token,origin:'https://isolated.invalid'}})).res.code,403);assert.equal(routeLevel('DELETE','/unknown'),3);});
test('registration cannot gain default supervisor access anonymously',async()=>{const {security}=fixture();const r=await call(security,{method:'POST',path:'/auth/register',headers:{origin:'https://isolated.invalid'},body:{email:'new@example.invalid'}});assert.equal(r.passed,false);assert.equal(r.res.code,401);});
test('case and trailing slash cannot weaken route permissions',async()=>{const {security,user}=fixture(),token=await security.sessions.issue(user);const r=await call(security,{method:'GET',path:'/FIREBASE/status/',headers:{cookie:'cd_session='+token}});assert.equal(r.res.code,403);});
test('expired session can log out but foreign-origin logout is denied',async()=>{const {security}=fixture();assert.equal((await call(security,{method:'POST',path:'/auth/logout',headers:{origin:'https://isolated.invalid'}})).passed,true);assert.equal((await call(security,{method:'POST',path:'/auth/logout',headers:{origin:'https://foreign.invalid'}})).res.code,403);});
test('operator requests do not pass administrative keys to legacy route handlers', async () => {
  const { security, user } = fixture();
  const token = await security.sessions.issue(user);
  const result = await call(security, {
    path: '/tempos-operacao/historico',
    headers: { cookie: 'cd_session=' + token, 'x-admin-key': 'test' },
    query: { adminKey: 'test' }, body: { adminKey: 'test' }
  });
  assert.equal(result.passed, true);
  assert.equal(result.req.headers['x-admin-key'], undefined);
  assert.equal(result.req.query.adminKey, undefined);
  assert.equal(result.req.body.adminKey, undefined);
});
test('destructive history actions require a manager', () => {
  assert.equal(routeLevel('POST','/tempos-operacao/excluir-intervalos'),3);
});
test('authenticated operators can authorize routine pause exports', () => {
  assert.equal(routeLevel('POST','/tempos-operacao/validar-exportacao'),1);
});

test('Firestore-primary login and session paths do not call Redis',async()=>{
 let redisCalls=0;
 const records=new Map();
 const user={id:'firebase-user',name:'Firebase',email:'firebase@example.invalid',cargo:'Operador',role:'colaborador',passwordHash:'hash',passwordSalt:'salt'};
 const sessionStore={get:async k=>records.get(k)||null,set:async(k,v,t,existing)=>{if(existing&&!records.has(k))return false;records.set(k,v);return true;},del:async k=>{records.delete(k)}};
 let rateCount=0;
 const loginRateLimitStore={consume:async()=>++rateCount};
 const redis=()=>{redisCalls++;throw Error('Redis must not be consulted')};
 const security=createSecurity({redis,findUser:id=>id===user.id?user:undefined,secret:'synthetic-secret-long-enough-for-test',origin:'https://isolated.invalid',production:true,firestorePrimary:true,sessionStore,loginRateLimitStore});
 const login=await call(security,{method:'POST',path:'/auth/login',headers:{origin:'https://isolated.invalid'},body:{email:user.email}});
 assert.equal(login.passed,true);
 assert.equal(rateCount,1);
 const token=await security.sessions.issue(user);
 const read=await call(security,{method:'GET',headers:{cookie:'cd_session='+token}});
 assert.equal(read.passed,true);
 await security.logout(read.req,read.res);
 assert.equal(redisCalls,0);
});
