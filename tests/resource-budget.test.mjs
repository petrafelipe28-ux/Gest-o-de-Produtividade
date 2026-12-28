import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['server/resourceBudgetManager.ts','server/boundedCache.ts'],bundle:true,outdir:'unused',platform:'node',format:'esm',write:false});
const load=async name=>import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles.find(x=>x.path.endsWith(name+'.js')).text).toString('base64'));
const {ResourceBudgetManager:BaseResourceBudgetManager,detectMemoryLimit}=await load('resourceBudgetManager');
class ResourceBudgetManager extends BaseResourceBudgetManager{
 constructor(...args){super(...args);const totals=new Map();this.attachFirestoreReservationStore(async r=>{
  const current=totals.get(r.day)||{reads:0,writes:0,deletes:0};const next={...current};next.reads+=8;next.writes+=2;next[r.kind]+=r.amount;
  for(const k of ['reads','writes','deletes'])if(next[k]+r.baseline[k]>Math.floor(r.limits[k]*.9))throw Object.assign(Error('budget'),{code:'FIRESTORE_BUDGET'});
  totals.set(r.day,next);
 });}
}
const {BoundedCache}=await load('boundedCache');
const env={RESOURCE_MEMORY_LIMIT_MB:'512',REDIS_USAGE_BASELINE_MONTH:'2026-12',REDIS_MONTHLY_COMMANDS_BASELINE:'381835',REDIS_PRIMARY_TEMPORARY:'true'};
const clock=()=>Date.parse('2026-12-14T15:00:00Z');
const usage=rss=>({rss,heapUsed:10,heapTotal:20,external:30,arrayBuffers:0});
function fake(store=new Map()){
 const calls=[];let offline=false;
 const client={calls,setOffline:x=>offline=x,sendCommand(c){calls.push(c.name);if(offline)c.reject(Error('offline'));else if(c.name==='eval'){
  const [, ,m,d,f,b,db,n,limit,dlimit,mc=0,dc=0]=c.args;const mk=m+f,dk=d+f;const used=store.get(mk)||0,day=store.get(dk)||0;
  if(used<Number(mc)||day<Number(dc))c.resolve(['invalid',String(used),String(day)]);
  else if(used+Number(b)+Number(n)>Number(limit)||day+Number(db)+Number(n)>Number(dlimit))c.resolve(['blocked',String(used),String(day)]);
  else{store.set(mk,used+Number(n));store.set(dk,day+Number(n));c.resolve(['reserved',String(used+Number(n)),String(day+Number(n))]);}
 }else c.resolve(c.name==='get'?'value':'OK');return c.promise;},command(name,args=[]){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});const c={name,args,resolve,reject,promise};this.sendCommand(c);return promise;},eval(...args){return this.command('eval',args);},get(key){return this.command('get',[key]);},pipeline(){const queue=[];const p={_queue:queue,get(key){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});queue.push({name:'get',args:[key],resolve,reject,promise});return p;},exec:()=>{for(const c of queue)client.sendCommand(c,{isPipeline:true});return Promise.all(queue.map(c=>c.promise));}};return p;}};
 return client;
}
test('memory limit uses the smallest real/configured limit; max and huge cgroup sentinel ignored',()=>{
 assert.deepEqual(detectMemoryLimit({},()=> 'max',()=>0),{bytes:512*1024**2,source:'estimativa conservadora de 512 MiB'});
 assert.equal(detectMemoryLimit({RESOURCE_MEMORY_LIMIT_MB:'512'},p=>p.endsWith('memory.max')?'268435456':'9223372036854771712',()=>1024**3).bytes,256*1024**2);
});
test('70% purges only registered disposable caches; 80% refuses heavy work',()=>{
 let rss=512*1024**2*.71;const manager=new ResourceBudgetManager(env,clock,()=>usage(rss));const cleaned=[];manager.registerCleaner(critical=>cleaned.push(critical));
 assert.equal(manager.memorySnapshot(true).level,'warning');assert.deepEqual(cleaned,[false]);rss=512*1024**2*.81;
 assert.equal(manager.memorySnapshot(true).level,'critical');assert.throws(()=>manager.assertHeavy(),{code:'MEMORY_CRITICAL'});assert.equal(cleaned.at(-1),true);
});
test('LRU, expiration, byte and key ceilings; values are shared references',()=>{
 let now=1;const cache=new BoundedCache(2,1024,()=>now),a={value:1};assert.equal(cache.set('a',a,1),true);cache.set('b',2);assert.equal(cache.get('a'),a);cache.set('c',3);assert.equal(cache.get('b'),undefined);now=1001;assert.equal(cache.get('a'),undefined);
 assert.equal(cache.set('huge','x'.repeat(2000)),false);assert.ok(cache.getStats().vsize<=1024);cache.reduce(true);assert.equal(cache.keys().length,0);
});
test('500 concurrent reads share leases, preserve feature context and do not reserve per request',async()=>{
 const client=fake(),manager=new ResourceBudgetManager(env,clock);manager.attachRedis(client);
 await Promise.all(Array.from({length:500},()=>manager.run('GET /ranking','critical',()=>client.get('base:caixas:v2'))));
 assert.equal(client.calls.filter(x=>x==='get').length,500);assert.ok(client.calls.filter(x=>x==='eval').length<=3);
 assert.equal(manager.snapshot().features.find(x=>x.feature==='GET /ranking').redis,500);
});
test('leases survive restart and share the critical reserve across instances',async()=>{
 const store=new Map();const configured={...env,REDIS_MONTHLY_COMMANDS_BASELINE:'499700'};const a=fake(store),b=fake(store);const ma=new ResourceBudgetManager(configured,clock),mb=new ResourceBudgetManager(configured,clock);ma.attachRedis(a);mb.attachRedis(b);
 await ma.run('POST /lancamentos','critical',()=>a.get('base:x'));
 await assert.rejects(mb.run('POST /lancamentos','critical',()=>b.get('base:x')),{code:'REDIS_BUDGET'});
 await assert.rejects(ma.run('GET /cache','normal',()=>a.get('cache:x')),{code:'REDIS_BUDGET'});
 assert.equal(b.calls.includes('get'),false);
});
test('unknown previous usage disables optional traffic, panel never performs Redis I/O',async()=>{
 const client=fake(),manager=new ResourceBudgetManager({},clock);manager.attachRedis(client);
 await assert.rejects(manager.run('optional','optional',()=>client.get('cache:x')),{code:'REDIS_USAGE_UNKNOWN'});
 await assert.rejects(manager.run('optional','optional',()=>client.pipeline().get('cache:x').exec()),{code:'REDIS_USAGE_UNKNOWN'});
 for(let n=0;n<100;n++)manager.snapshot();assert.equal(client.calls.length,0);assert.equal(manager.snapshot().redis.remaining,null);
});
test('pipeline is reserved as a whole and cannot hang or enqueue a partial denied batch',async()=>{
 const client=fake(),manager=new ResourceBudgetManager(env,clock);manager.attachRedis(client);assert.deepEqual(await client.pipeline().get('a').get('b').exec(),['value','value']);
 const denied=fake(),m=new ResourceBudgetManager({...env,REDIS_MONTHLY_COMMANDS_BASELINE:'499999'},clock);m.attachRedis(denied);
 await assert.rejects(denied.pipeline().get('a').get('b').exec(),{code:'REDIS_BUDGET'});assert.equal(denied.calls.includes('get'),false);
});
test('dependency outage opens backoff and never substitutes Firestore',async()=>{
 const client=fake(),manager=new ResourceBudgetManager(env,clock);client.setOffline(true);manager.attachRedis(client);
 await assert.rejects(client.get('base:x'),{code:'REDIS_UNAVAILABLE'});const calls=client.calls.length;
 await assert.rejects(client.get('base:x'),{code:'REDIS_CIRCUIT_OPEN'});assert.equal(client.calls.length,calls);
 let invoked=0;await assert.rejects(manager.firestore('reads',1,async()=>{invoked++;}),{code:'FIRESTORE_SUSPENDED'});assert.equal(invoked,0);
});
test('Firestore quotas reserve before calling SDK, circuit breaker prevents repetition',async()=>{
 const client=fake(),manager=new ResourceBudgetManager({...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_DAILY_READ_LIMIT:'10'},clock);manager.attachRedis(client);let calls=0;
 await assert.rejects(manager.firestore('reads',10,async()=>calls++),{code:'FIRESTORE_BUDGET'});assert.equal(calls,0);
 const manager2=new ResourceBudgetManager({...env,REDIS_PRIMARY_TEMPORARY:'false'},clock),client2=fake();manager2.attachRedis(client2);
 await assert.rejects(manager2.firestore('reads',1,async()=>{calls++;throw Object.assign(Error('quota'),{code:'resource-exhausted'});}),{code:'resource-exhausted'});
 await assert.rejects(manager2.firestore('reads',1,async()=>calls++),{code:'FIRESTORE_CIRCUIT_OPEN'});assert.equal(calls,1);
});
test('Excel concurrency is bounded independently of process-local download coalescing',()=>{
 const manager=new ResourceBudgetManager(env,clock,()=>usage(80*1024**2));const release=manager.acquireWorker();assert.throws(()=>manager.acquireWorker(),{code:'EXPORT_BUSY'});release();release();manager.acquireWorker()();
});

test('daily discretionary limit never blocks the durable box complement',async()=>{
 const client=fake(),manager=new ResourceBudgetManager({...env,REDIS_USAGE_BASELINE_DAY:'2026-12-14',REDIS_DAILY_COMMANDS_BASELINE:'15274'},clock);manager.attachRedis(client);
 assert.equal(await manager.run('GET /caixas_base','normal',()=>client.get('caixas:importacao:pendentes:synthetic')),'value');
 await assert.rejects(manager.run('GET /cache','normal',()=>client.get('cache:x')),{code:'REDIS_BUDGET'});
});
test('denied noncritical reservation does not open the Redis circuit for essential work',async()=>{
 const client=fake(),manager=new ResourceBudgetManager({...env,REDIS_MONTHLY_COMMANDS_BASELINE:'474750'},clock);manager.attachRedis(client);
 await assert.rejects(client.get('cache:x'),{code:'REDIS_BUDGET'});
 assert.equal(await client.get('base:essential'),'value');
});

test('measured checkpoint preserves durable reservation history and refuses a lost ledger',async()=>{const store=new Map([['{gb-resource}:month:2026-12redis',102620],['{gb-resource}:day:2026-12-14redis',102620]]);const configured={...env,REDIS_MONTHLY_COMMANDS_BASELINE:'432521',REDIS_DAILY_COMMANDS_BASELINE:'50686',REDIS_USAGE_BASELINE_DAY:'2026-12-14',REDIS_MONTHLY_RESERVED_CHECKPOINT:'102620',REDIS_DAILY_RESERVED_CHECKPOINT:'102620'};const c=fake(store),manager=new ResourceBudgetManager(configured,clock);manager.attachRedis(c);assert.equal(await c.get('cd:session:synthetic'),'value');assert.ok(store.get('{gb-resource}:month:2026-12redis')>102620);const missing=fake(),m=new ResourceBudgetManager(configured,clock);m.attachRedis(missing);await assert.rejects(missing.get('cd:session:synthetic'),{code:'REDIS_LEDGER_INVALID'});});

test('registered script estimate uses event count rather than multiplying every argument by every call',async()=>{const c=fake(),manager=new ResourceBudgetManager(env,clock);manager.attachRedis(c);const script='for i=1,#ARGV,3 do redis.call(\'HGET\',KEYS[1],ARGV[i]); redis.call(\'HGET\',KEYS[2],ARGV[i]); redis.call(\'HSET\',KEYS[1],ARGV[i],ARGV[i+1]); end';manager.registerScript(script,args=>1+3*Math.ceil(Math.max(0,args.length-4)/3));const args=[script,2,'sharepoint:a','sharepoint:b',...Array(96).fill('x')];assert.equal(manager.cost({name:'eval',args}),97);});

test('Firestore concurrent reads share durable credits; restart cannot reuse previous credits',async()=>{
 const store=new Map(),config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_DAILY_READ_LIMIT:'300'};
 const c=fake(store),manager=new ResourceBudgetManager(config,clock);manager.attachRedis(c);let calls=0;
 await Promise.all(Array.from({length:200},()=>manager.firestore('reads',1,async()=>++calls)));
 assert.equal(calls,200);assert.equal(store.get('{gb-resource}:firebase:day:2026-12-14reads'),256);
 assert.ok(c.calls.filter(x=>x==='eval').length<=4);
 const c2=fake(store),m2=new ResourceBudgetManager(config,clock);m2.attachRedis(c2);
 await m2.firestore('reads',14,async()=>{calls+=14;return calls;});
 await assert.rejects(m2.firestore('reads',1,async()=>++calls),{code:'FIRESTORE_BUDGET'});
 assert.equal(store.get('{gb-resource}:firebase:day:2026-12-14reads'),270);
 assert.equal(calls,214);
});
test('Firestore leases expire at Pacific daily boundary; write credits are separate',async()=>{
 let now=Date.parse('2026-12-14T23:59:59-08:00');const store=new Map(),c=fake(store);
 const m=new ResourceBudgetManager({...env,REDIS_PRIMARY_TEMPORARY:'false'},()=>now);m.attachRedis(c);
 await m.firestore('reads',1,async()=>true);await m.firestore('writes',1,async()=>true);
 assert.equal(store.get('{gb-resource}:firebase:day:2026-12-14reads'),128);
 assert.equal(store.get('{gb-resource}:firebase:day:2026-12-14writes'),32);
 now+=1000;await m.firestore('reads',1,async()=>true);
 assert.equal(store.get('{gb-resource}:firebase:day:2026-12-15reads'),128);
 assert.equal(m.snapshot().firestore.writesReservedThisProcess,1);
});
test('new Firebase uses a separate durable quota ledger without erasing or spending the legacy project ledger',async()=>{
 const c=fake();
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T15:00:00Z',FIRESTORE_DAILY_READS_BASELINE:'100',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 const m=new ResourceBudgetManager(config,clock);m.attachRedis(c);let called=0;
 await m.firestore('reads',1,async()=>called++);
 assert.equal(called,1);
 assert.equal(c.calls.filter(x=>x==='eval').length,0);
 assert.equal(m.snapshot().firestore.dailyBaselineKnown,true);assert.equal(m.snapshot().firestore.readsRemaining,49772);
});
test('new Firebase baselines require the matching project as well as the provider day',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T15:00:00Z',FIRESTORE_DAILY_READS_BASELINE:'44872',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 const m=new ResourceBudgetManager(config,clock),c=fake();m.attachRedis(c);let called=0;
 await m.firestore('reads',1,async()=>called++);
 await m.firestore('reads',1,async()=>called++);
 assert.equal(called,2);assert.equal(m.snapshot().firestore.dailyBaselineKnown,true);
});
test('synthetic primary budget requires both fixed loopback emulators and demo project',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'demo-cd-validation',CD_LOCAL_PRIMARY_EMULATOR:'yes',FIRESTORE_EMULATOR_HOST:'127.0.0.1:18082',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:19099',FIRESTORE_USAGE_BASELINE_PROJECT:'demo-cd-validation',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T15:00:00Z',FIRESTORE_DAILY_READS_BASELINE:'0',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 await new ResourceBudgetManager(config,clock).firestore('reads',1,async()=>true);
 for(const patch of [{FIRESTORE_EMULATOR_HOST:'other:18082'},{FIREBASE_AUTH_EMULATOR_HOST:''},{CD_LOCAL_PRIMARY_EMULATOR:''}])await assert.rejects(new ResourceBudgetManager({...config,...patch},clock).firestore('reads',1,async()=>true),{code:'FIRESTORE_USAGE_UNKNOWN'});
});
test('new Firebase blocks absent, invalid, stale and wrong-project measurements before using cached credits',async()=>{
 const base={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T15:00:00Z',FIRESTORE_DAILY_READS_BASELINE:'0',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 for(const patch of [{FIRESTORE_USAGE_BASELINE_PROJECT:''},{FIRESTORE_BACKEND_PROJECT_ID:'wrong'},{FIRESTORE_USAGE_BASELINE_DAY:''},{FIRESTORE_USAGE_BASELINE_AT:''},{FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T14:50:00Z'},{FIRESTORE_DAILY_READS_BASELINE:'1.5'},{FIRESTORE_DAILY_WRITES_BASELINE:'1e3'},{FIRESTORE_DAILY_DELETES_BASELINE:'-1'}]){
  const c=fake(),m=new ResourceBudgetManager({...base,...patch},clock);m.attachRedis(c);let invoked=0;
  await assert.rejects(m.firestore('reads',1,async()=>invoked++),{code:'FIRESTORE_USAGE_UNKNOWN'});assert.equal(invoked,0);assert.equal(c.calls.includes('eval'),false);
 }
});
test('stale process-local Firebase credits stop at the Pacific day boundary',async()=>{
 let now=Date.parse('2026-12-15T07:59:59Z');const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-15T07:59:30Z',FIRESTORE_DAILY_READS_BASELINE:'0',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 const c=fake(),m=new ResourceBudgetManager(config,()=>now);m.attachRedis(c);let invoked=0;
 await m.firestore('reads',1,async()=>++invoked);assert.equal(invoked,1);
 now=Date.parse('2026-12-15T08:00:00Z');
 await assert.rejects(m.firestore('reads',1,async()=>++invoked),{code:'FIRESTORE_USAGE_UNKNOWN'});assert.equal(invoked,1);
});
test('a stale baseline can spend only a previously committed block, never reserve or restore one',async()=>{
 let now=Date.parse('2026-12-14T15:00:00Z');
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T15:00:00Z',FIRESTORE_DAILY_READS_BASELINE:'0',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 const m=new BaseResourceBudgetManager(config,()=>now);let reservations=0;
 m.attachFirestoreReservationStore(async()=>{reservations++;});
 await m.firestore('reads',1,async()=>true);now+=301000;
 await m.firestore('reads',127,async()=>true);assert.equal(reservations,1);
 await assert.rejects(m.firestore('reads',1,async()=>true),{code:'FIRESTORE_USAGE_UNKNOWN'});
 const restarted=new BaseResourceBudgetManager(config,()=>now);restarted.attachFirestoreReservationStore(async()=>{reservations++;});
 await assert.rejects(restarted.firestore('reads',1,async()=>true),{code:'FIRESTORE_USAGE_UNKNOWN'});assert.equal(reservations,1);
});
test('a verified inherited handoff budget permits reads and writes but never unmeasured deletes',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade'};
 const c=fake(),m=new ResourceBudgetManager(config,clock);m.attachRedis(c);m.inheritFirestoreBudget('2026-12-14',100,200);let invoked=0;
 await m.firestore('reads',1,async()=>++invoked);await m.firestore('writes',1,async()=>++invoked);
 await assert.rejects(m.firestore('deletes',1,async()=>++invoked),{code:'FIRESTORE_USAGE_UNKNOWN'});assert.equal(invoked,2);
});
test('Firestore-primary Firestore credits execute without attaching or calling Redis',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade'};
 const m=new ResourceBudgetManager(config,clock);m.inheritFirestoreBudget('2026-12-14',100,200);let invoked=0;
 await m.firestore('reads',1,async()=>++invoked);
 await m.firestore('writes',1,async()=>++invoked);
 assert.equal(invoked,2);
 assert.equal(m.snapshot().firestore.readsReservedThisProcess,1);
 assert.equal(m.snapshot().firestore.writesReservedThisProcess,1);
});
test('Firestore primary blocks before SDK access when persistent reservation store is missing',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade'};
 const m=new BaseResourceBudgetManager(config,clock);m.inheritFirestoreBudget('2026-12-14',0,0);let invoked=0;
 await assert.rejects(m.firestore('reads',1,async()=>++invoked),{code:'FIRESTORE_LEDGER_UNAVAILABLE'});assert.equal(invoked,0);
});
test('unavailable persistent ledger fails closed and never spends an unconfirmed reservation',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade'};
 const m=new BaseResourceBudgetManager(config,clock);m.inheritFirestoreBudget('2026-12-14',0,0);let called=0,reservations=0;
 m.attachFirestoreReservationStore(async()=>{reservations++;throw Error('unavailable');});
 await assert.rejects(m.firestore('reads',1,async()=>++called),/unavailable/);
 await assert.rejects(m.firestore('reads',1,async()=>++called),/unavailable/);
 assert.equal(called,0);assert.equal(reservations,2);
});
test('Firestore-primary charges every operation and resets daily accounting only with a fresh baseline',async()=>{
 let now=Date.parse('2026-12-15T07:59:59Z');
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade',FIRESTORE_DAILY_READ_LIMIT:'10',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-15T07:59:30Z',FIRESTORE_DAILY_READS_BASELINE:'0',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 const m=new ResourceBudgetManager(config,()=>now);await m.firestore('reads',1,async()=>true);
 await assert.rejects(m.firestore('reads',1,async()=>true),{code:'FIRESTORE_BUDGET'});
 now=Date.parse('2026-12-15T08:00:00Z');await assert.rejects(m.firestore('reads',1,async()=>true),{code:'FIRESTORE_USAGE_UNKNOWN'});
 config.FIRESTORE_USAGE_BASELINE_DAY='2026-12-15';config.FIRESTORE_USAGE_BASELINE_AT='2026-12-15T08:00:00Z';await m.firestore('reads',1,async()=>true);
});
test('business and permission errors do not open the shared Firestore circuit; outages do',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_BACKEND_TARGET:'cd-produtividade',FIRESTORE_BACKEND_PROJECT_ID:'cd-produtividade'};
 const m=new ResourceBudgetManager(config,clock);m.inheritFirestoreBudget('2026-12-14',0,0);
 for(const code of ['WORKER_CLAIM_LOST','permission-denied','already-exists']){await assert.rejects(m.firestore('reads',1,async()=>{throw Object.assign(Error('failure'),{code});}),{code});assert.equal(await m.firestore('reads',1,async()=>true),true);}
 await assert.rejects(m.firestore('reads',1,async()=>{throw Object.assign(Error('outage'),{code:'unavailable'});}),{code:'unavailable'});
 await assert.rejects(m.firestore('reads',1,async()=>true),{code:'FIRESTORE_CIRCUIT_OPEN'});
});
test('Firestore writes and deletes reserve independent daily quotas',async()=>{
 const config={...env,REDIS_PRIMARY_TEMPORARY:'false',FIRESTORE_DAILY_READ_LIMIT:'50000',FIRESTORE_DAILY_WRITE_LIMIT:'100',FIRESTORE_DAILY_DELETE_LIMIT:'100',FIRESTORE_USAGE_BASELINE_PROJECT:'cd-produtividade',FIRESTORE_USAGE_BASELINE_DAY:'2026-12-14',FIRESTORE_USAGE_BASELINE_AT:'2026-12-14T15:00:00Z',FIRESTORE_DAILY_READS_BASELINE:'0',FIRESTORE_DAILY_WRITES_BASELINE:'0',FIRESTORE_DAILY_DELETES_BASELINE:'0'};
 const c=fake(),m=new ResourceBudgetManager(config,clock);m.attachRedis(c);let writes=0,deletes=0;
 await m.firestore('writes',1,async()=>writes++);await m.firestore('deletes',1,async()=>deletes++);
 assert.equal(writes,1);assert.equal(deletes,1);assert.equal(c.calls.filter(x=>x==='eval').length,3);
});
