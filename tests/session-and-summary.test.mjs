import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compile=async p=>import('data:text/javascript;base64,'+Buffer.from((await build({entryPoints:[p],bundle:true,platform:'node',format:'esm',write:false})).outputFiles[0].text).toString('base64'));
const {summarizeLaunches}=await compile('server/launchSummary.ts');
const {issueSession,revokeSession,apiSessionMiddleware,elevateSession}=await compile('server/apiSession.ts');
function setup(role='colaborador'){
 const actor={email:`${Math.random()}@example.test`,name:'Teste',role,passwordHash:'hash',passwordSalt:'salt'};
 const req={method:'GET',path:'/lancamentos',headers:{host:'app.test'},body:{},query:{},ip:actor.email,secure:true};
 const res={locals:{},code:200,status(n){this.code=n;return this;},json(v){this.result=v;return this;},cookie(n,v,o){req.headers.cookie=`${n}=${v}`;this.options=o;},clearCookie(){}};
 const middleware=apiSessionMiddleware(e=>e===actor.email?actor:null,k=>k==='test-recovery');
 return {actor,req,res,middleware,run(){let next=false;middleware(req,res,()=>next=true);return next;}};
}
test('count exceeds page size and uses Sao Paulo midnight boundary',()=>{
 const rows=Array.from({length:401},()=>({data:'2026-11-06T15:00:00Z'}));
 rows.push({data:'2026-11-07T02:59:59Z'},{data:'2026-11-07T03:00:00Z'},{data:'invalid'});
 assert.deepEqual(summarizeLaunches(rows,new Date('2026-11-06T23:00:00Z')),{data:'2026-11-06',total:404,totalHoje:402});
});
test('anonymous read and write cannot supply a forged identity',()=>{
 const x=setup();x.req.body.requesterEmail='admin@example.test';assert.equal(x.run(),false);assert.equal(x.res.code,401);
 x.req.method='POST';assert.equal(x.run(),false);
});
test('session cookie is secure and request actor overrides client identity',()=>{
 const x=setup();issueSession(x.req,x.res,x.actor);x.req.body.autor_email='forged';
 assert.equal(x.run(),true);assert.equal(x.req.body.autor_email,x.actor.email);
 assert.equal(x.res.options.httpOnly,true);assert.equal(x.res.options.secure,true);assert.equal(x.res.options.sameSite,'strict');
});
test('low-level session cannot delete records or restore database',()=>{
 const x=setup();issueSession(x.req,x.res,x.actor);x.req.path='/lancamentos/1';x.req.method='DELETE';assert.equal(x.run(),false);assert.equal(x.res.code,403);
 x.req.path='/network-storage/restore';x.req.method='POST';assert.equal(x.run(),false);
});
test('logout and password change revoke previous sessions',()=>{
 const x=setup();issueSession(x.req,x.res,x.actor);revokeSession(x.req,x.res);assert.equal(x.run(),false);
 issueSession(x.req,x.res,x.actor);x.actor.passwordHash='new';assert.equal(x.run(),false);
});
test('cross-origin writes are rejected even with session',()=>{
 const x=setup();issueSession(x.req,x.res,x.actor);x.req.method='POST';x.req.headers.origin='https://evil.test';assert.equal(x.run(),false);assert.equal(x.res.code,403);
});
test('temporary admin elevation expires and session expires after eight hours',()=>{
 const x=setup();const clock=Date.now;let now=clock();Date.now=()=>now;
 try{issueSession(x.req,x.res,x.actor);elevateSession(x.req);x.req.path='/firebase/sync';x.req.method='POST';assert.equal(x.run(),true);now+=6*60000;assert.equal(x.run(),false);now+=8*3600000;assert.equal(x.run(),false);assert.equal(x.res.code,401);}finally{Date.now=clock;}
});
test('recovery requires a valid server-side key; credentials are rate limited',()=>{
 const x=setup();x.req.method='POST';x.req.path='/auth/reset-password';assert.equal(x.run(),false);x.req.body.adminKey='test-recovery';assert.equal(x.run(),true);
 const y=setup();y.req.method='POST';y.req.path='/auth/login';for(let i=0;i<20;i++)assert.equal(y.run(),true);assert.equal(y.run(),false);assert.equal(y.res.code,429);
});
