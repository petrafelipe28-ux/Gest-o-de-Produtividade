import {applicationBudgetEnabled,applicationCaps,type Reservation,type Counts} from './firestoreApplicationBudget.ts';
import {AsyncLocalStorage} from 'node:async_hooks';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
export type Priority='critical'|'normal'|'optional';
type Context={feature:string;priority:Priority;bypass?:boolean};
type Totals={redis:number;redisReserved:number;firestoreReads:number;firestoreWrites:number;firestoreDeletes:number;blocked:number};
const integer=(v:unknown,fallback:number,min=0,max=Number.MAX_SAFE_INTEGER)=>{const n=Number(v);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:fallback;};
const budgetError=(code:string)=>Object.assign(new Error('Recurso temporariamente protegido; dados preservados. Tente novamente mais tarde.'),{code,statusCode:503});
export function detectMemoryLimit(env:NodeJS.ProcessEnv=process.env,read=(p:string)=>readFileSync(p,'utf8'),constrained=()=>process.constrainedMemory?.()||0){
 const limits:number[]=[];
 try{const n=constrained();if(n>0)limits.push(n);}catch{}
 for(const file of ['/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.limit_in_bytes'])try{const n=Number(read(file).trim());if(Number.isFinite(n)&&n>0&&n<2**50)limits.push(n);}catch{}
 const configured=integer(env.RESOURCE_MEMORY_LIMIT_MB,0,0,65536)*1024**2;if(configured)limits.push(configured);
 return {bytes:limits.length?Math.min(...limits):512*1024**2,source:limits.length?'cgroup/processo/configuração':'estimativa conservadora de 512 MiB'};
}
/** Reservations survive restart. A lease is never refunded after an uncertain outcome.
 * Only budget metadata is touched; never operational keys. Two keys share a hash tag. */
export const RESERVE_RESOURCE_BUDGET=`
for i=1,2 do local t=redis.call('TYPE',KEYS[i]); if type(t)=='table' then t=t.ok end if t~='hash' and t~='none' then return {'invalid'} end end
local used=tonumber(redis.call('HGET',KEYS[1],ARGV[1]) or '0')
local daily=tonumber(redis.call('HGET',KEYS[2],ARGV[1]) or '0')
local base=tonumber(ARGV[2]); local daybase=tonumber(ARGV[3]);local amount=tonumber(ARGV[4])
-- A measured checkpoint is valid only while its original durable ledger survives.
if used<tonumber(ARGV[7] or '0') or daily<tonumber(ARGV[8] or '0') then return {'invalid',tostring(used),tostring(daily)} end
if used+base+amount>tonumber(ARGV[5]) or daily+daybase+amount>tonumber(ARGV[6]) then return {'blocked',tostring(used),tostring(daily)} end
redis.call('HINCRBY',KEYS[1],ARGV[1],amount);redis.call('HINCRBY',KEYS[2],ARGV[1],amount)
redis.call('EXPIRE',KEYS[1],8640000);redis.call('EXPIRE',KEYS[2],8640000)
return {'reserved',tostring(used+amount),tostring(daily+amount)}
`;
export class ResourceBudgetManager {
 readonly context=new AsyncLocalStorage<Context>();
 readonly startedAt=new Date().toISOString();
 readonly memoryLimit:ReturnType<typeof detectMemoryLimit>;
 private peak=0;private lastSample=0;private sample:any;private cached:any;private cachedAt=0;
 private cleaners=new Set<(critical:boolean)=>void>();private memoryState='normal';
 private rows=new Map<string,Totals>();private cacheHits=0;private cacheMisses=0;
 private client:any;private rawEval?: (...args:any[])=>Promise<any>;
 private lease=0;private leasePeriod='';private setupDebt=0;private lock:Promise<unknown>=Promise.resolve();
 private ledger={month:0,day:0,period:''};private redisFailures=0;private redisNextAttempt=0;
 private firebaseLedger={day:'',reads:0,writes:0,deletes:0};private firebaseLease={day:'',reads:0,writes:0,deletes:0};private firebaseLock:Promise<unknown>=Promise.resolve();private firestoreOpenUntil=0;private firestoreFailures=0;private pending:number|null=null;
 private firestoreReservationStore?: (request:Reservation)=>Promise<unknown>;
 private applicationReserved?:{day:string;counts:Counts};
 private scripts=new Map<string,(args:any[])=>number>();private workers=0;private provider:any=null;private providerSample=0;private providerRead:Promise<void>|null=null;
 readonly env:NodeJS.ProcessEnv;
 private clock:()=>number;
 private memory:()=>NodeJS.MemoryUsage;
 constructor(env:NodeJS.ProcessEnv=process.env,clock=()=>Date.now(),memory=()=>process.memoryUsage()){
  this.env=env;this.clock=clock;this.memory=memory;this.memoryLimit=detectMemoryLimit(env);
 }
 run<T>(feature:string,priority:Priority,fn:()=>T):T{return this.context.run({feature:feature.slice(0,80),priority},fn);}
 registerCleaner(clean:(critical:boolean)=>void){this.cleaners.add(clean);return()=>this.cleaners.delete(clean);}
 registerScript(script:string,cost:(args:any[])=>number){this.scripts.set(script,cost);}
 attachFirestoreReservationStore(store:NonNullable<ResourceBudgetManager['firestoreReservationStore']>){this.firestoreReservationStore=store;}
 private row(){const name=this.context.getStore()?.feature||'background';const key=this.rows.has(name)||this.rows.size<96?name:'other';let row=this.rows.get(key);if(!row){row={redis:0,redisReserved:0,firestoreReads:0,firestoreWrites:0,firestoreDeletes:0,blocked:0};this.rows.set(key,row);}return row;}
 noteCache(hit:boolean){if(hit)this.cacheHits++;else this.cacheMisses++;}
 setPending(n:number|null){this.pending=n;}
 memorySnapshot(force=false){
  const now=this.clock();if(!force&&this.sample&&now-this.lastSample<1000)return this.sample;
  const m=this.memory();this.peak=Math.max(this.peak,m.rss);const ratio=m.rss/this.memoryLimit.bytes;
  const level=ratio>=.8?'critical':ratio>=.7?'warning':'normal';
  if(level!=='normal')for(const clean of this.cleaners)clean(level==='critical');
  this.memoryState=level;this.lastSample=now;
  return this.sample={...m,peakRss:this.peak,limit:this.memoryLimit.bytes,limitSource:this.memoryLimit.source,ratio,level};
 }
 assertHeavy(){if(this.memorySnapshot().level==='critical')throw budgetError('MEMORY_CRITICAL');}
 acquireWorker(){this.assertHeavy();if(this.memorySnapshot().rss+128*1024**2>this.memoryLimit.bytes*.8)throw budgetError('EXPORT_MEMORY_HEADROOM');if(this.workers)throw budgetError('EXPORT_BUSY');this.workers++;let done=false;return()=>{if(!done){done=true;this.workers--;}};}
 private firebaseDay(at=this.clock()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));}
 private firebaseScope(){return this.env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'?':cd-produtividade':'';}
 private inheritedFirestoreBudget?:{day:string;reads:number;writes:number};
 private strictCount(value:unknown):number|null{if(typeof value!=='string'||!/^(0|[1-9]\d*)$/.test(value))return null;const n=Number(value);return Number.isSafeInteger(n)?n:null;}
 private measuredFirestoreBaseline(day:string){
  const local=this.env.CD_LOCAL_PRIMARY_EMULATOR==='yes'&&this.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:18082'&&this.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:19099'&&this.env.FIRESTORE_BACKEND_PROJECT_ID==='demo-cd-validation';
  if(this.env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'&&this.env.FIRESTORE_BACKEND_PROJECT_ID!=='cd-produtividade'&&!local)return null;
  const expectedProject=local?'demo-cd-validation':this.env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'?'cd-produtividade':this.env.FIRESTORE_BACKEND_PROJECT_ID;
  if(!expectedProject||this.env.FIRESTORE_USAGE_BASELINE_PROJECT!==expectedProject||this.env.FIRESTORE_USAGE_BASELINE_DAY!==day)return null;
  const at=this.env.FIRESTORE_USAGE_BASELINE_AT||'';
  if(!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(at))return null;
  const timestamp=Date.parse(at),age=this.clock()-timestamp;
  if(!Number.isFinite(timestamp)||age < -30_000||age>300_000||this.firebaseDay(timestamp)!==day)return null;
  const reads=this.strictCount(this.env.FIRESTORE_DAILY_READS_BASELINE),writes=this.strictCount(this.env.FIRESTORE_DAILY_WRITES_BASELINE),deletes=this.strictCount(this.env.FIRESTORE_DAILY_DELETES_BASELINE);
  return reads===null||writes===null||deletes===null?null:{reads,writes,deletes};
 }
 private firebaseBaselineKnown(day:string){return this.inheritedFirestoreBudget?.day===day||this.measuredFirestoreBaseline(day)!==null;}
 private firebaseBaseline(kind:'reads'|'writes'|'deletes',day=this.firebaseDay()){
  const external=this.measuredFirestoreBaseline(day)?.[kind]??0;
  const inherited=kind==='deletes'?0:(this.inheritedFirestoreBudget?.day===day?this.inheritedFirestoreBudget[kind]:0);
  return Math.max(external,inherited);
 }
 public inheritFirestoreBudget(day:string,reads:number,writes:number){
  if(!this.firebaseScope()||!/^\d{4}-\d{2}-\d{2}$/.test(day)||![reads,writes].every(n=>Number.isSafeInteger(n)&&n>=0))throw budgetError('FIRESTORE_MIGRATION_BUDGET_INVALID');
  if(day!==this.firebaseDay())return;
  this.inheritedFirestoreBudget={day,reads:Math.max(reads,this.inheritedFirestoreBudget?.reads||0),writes:Math.max(writes,this.inheritedFirestoreBudget?.writes||0)};
  this.cachedAt=0;
 }
 private periods(){const date=new Date(this.clock());return {month:date.toISOString().slice(0,7),day:date.toISOString().slice(0,10),daysLeft:new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()-date.getUTCDate()+1};}
 private baseline(){const p=this.periods();const known=this.env.REDIS_USAGE_BASELINE_MONTH===p.month&&/^\d+$/.test(this.env.REDIS_MONTHLY_COMMANDS_BASELINE||'');const dayKnown=this.env.REDIS_USAGE_BASELINE_DAY===p.day;
  const month=known?integer(this.env.REDIS_MONTHLY_COMMANDS_BASELINE,0):0,day=dayKnown?integer(this.env.REDIS_DAILY_COMMANDS_BASELINE,0):0;
  const monthCheckpoint=known?integer(this.env.REDIS_MONTHLY_RESERVED_CHECKPOINT,0,0,month):0;
  const dayCheckpoint=dayKnown?integer(this.env.REDIS_DAILY_RESERVED_CHECKPOINT,0,0,500000):0;
  // New baseline is measured usage plus headroom; offset only reservations already covered by that measurement.
  // Daily effective baseline can be negative because preventive reservations can exceed actual daily use.
  return {known,month:month-monthCheckpoint,day:day-dayCheckpoint,monthCheckpoint,dayCheckpoint};}
 private limits(priority:Priority){const p=this.periods(),base=this.baseline();const monthly=integer(this.env.REDIS_MONTHLY_COMMAND_LIMIT,500000,1000,500000);const reserve=integer(this.env.REDIS_CRITICAL_RESERVE,25000,1000,monthly);const remaining=Math.max(0,monthly-base.month-this.ledger.month);
  const daily=Math.max(512,Math.floor(remaining/p.daysLeft));return {monthly:priority==='critical'?monthly:monthly-reserve,daily:priority==='critical'?monthly:daily,base};}
 /** Global leases amortize budget accounting; Lua's own calls are included (11). */
 private async take(cost:number,priority:Priority){
  if(this.context.getStore()?.bypass)return;
  const p=this.periods();if(this.leasePeriod!==p.day){this.lease=0;this.leasePeriod=p.day;}
  if(priority==='optional'&&!this.baseline().known){this.row().blocked++;throw budgetError('REDIS_USAGE_UNKNOWN');}
  if(!this.rawEval){this.row().blocked++;throw budgetError('REDIS_UNAVAILABLE');}
  const work=this.lock.then(async()=>{
   const limits=this.limits(priority);
   const setupDebt=this.setupDebt,needed=cost+setupDebt;
   // Never let a normal request consume capacity reserved by a critical lease.
   if(priority!=='critical'&&(limits.base.month+this.ledger.month>=limits.monthly||this.ledger.day+limits.base.day>=limits.daily))throw budgetError('REDIS_BUDGET');
   if(this.lease>=needed){this.lease-=needed;this.setupDebt-=setupDebt;return;}
   if(this.clock()<this.redisNextAttempt)throw budgetError('REDIS_CIRCUIT_OPEN');
   // Optional maintenance must not reserve an entire 256-command lease for a small request.
   const amount=Math.max(priority==='optional'?32:256,needed+11),tag='{gb-resource}';
   let result:any;
   try{result=await this.context.run({feature:'resource-reservation',priority:'critical',bypass:true},()=>this.rawEval!(RESERVE_RESOURCE_BUDGET,2,tag+':month:'+p.month,tag+':day:'+p.day,'redis',String(limits.base.month),String(limits.base.day),String(amount),String(limits.monthly),String(limits.daily),String(limits.base.monthCheckpoint),String(limits.base.dayCheckpoint)));
    this.redisFailures=0;this.redisNextAttempt=0;
   }catch{this.redisFailures++;this.redisNextAttempt=this.clock()+Math.min(30000,1000*2**Math.min(this.redisFailures,5));throw budgetError('REDIS_UNAVAILABLE');}
   if(!Array.isArray(result)||result[0]!=='reserved'){this.lease=0;if(result?.[1])this.ledger={month:Number(result[1]),day:Number(result[2]),period:p.day};throw budgetError(result?.[0]==='invalid'?'REDIS_LEDGER_INVALID':'REDIS_BUDGET');}
   this.ledger={month:Number(result[1]),day:Number(result[2]),period:p.day};this.lease=amount-11-needed;this.setupDebt-=setupDebt;this.row().redisReserved+=amount;
  });this.lock=work.catch(()=>{});try{await work;}catch(error){this.row().blocked++;throw error;}
 }
 private cost(command:any){
  if(['auth','hello','reset','ping','select','quit','info','config','command'].includes(command.name))return 0;
  if(!['eval','eval_ro','evalsha','evalsha_ro'].includes(command.name))return 1;
  const script=String(command.args?.[0]||''),known=this.scripts.get(script);if(known)return known(command.args);
  const calls=(script.match(/redis\.(?:call|pcall)\s*\(/g)||[]).length;
  // Legacy scripts with data-dependent loops have conservative estimates, not billing telemetry.
  let size=Math.max(1,Number(command.args?.[1])||1);for(const value of command.args||[]){if(typeof value==='string'&&value.length<2*1024**2&&value.startsWith('['))try{const rows=JSON.parse(value);if(Array.isArray(rows))size=Math.max(size,rows.length);}catch{}}
  return Math.max(1,1+calls*(/\b(for|while)\b/.test(script)?Math.max(size,(command.args?.length||3)-3):1));
 }
 attachRedis(client:any){
  if(this.client===client)return;this.client=client;this.rawEval=client.eval.bind(client);
  const send=client.sendCommand.bind(client),manager=this;
  for(const name of ['pipeline','multi'])if(typeof client[name]==='function'){
   const factory=client[name].bind(client);
   client[name]=(...args:any[])=>{
    const pipeline=factory(...args);if(!pipeline||typeof pipeline.exec!=='function')return pipeline;
    const exec=pipeline.exec.bind(pipeline);
    pipeline.exec=(callback?:any)=>{
     const work=async()=>{
      const cost=(pipeline._queue||[]).reduce((sum:number,c:any)=>sum+manager.cost(c),0);
      await manager.take(cost,manager.context.getStore()?.priority==='optional'?'optional':'critical');manager.row().redis+=cost;
      const current=manager.context.getStore();
      return manager.context.run({feature:current?.feature||'background',priority:'critical',bypass:true},()=>exec());
     };
     const result=work();if(typeof callback==='function')result.then(x=>callback(null,x),e=>callback(e));return result;
    };return pipeline;
   };
  }

  client.sendCommand=function(command:any,...rest:any[]){
   // ioredis 6 waits for CLIENT setup replies before becoming ready. These
   // commands must not wait on a budget EVAL queued until that same readiness.
   // Keep AUTH/ready checks intact; reserve billed setup debt on the next operation.
   const setup=client.status==='connect'&&(
    command.name==='client'&&['setinfo','setname'].includes(String(command.args?.[0]).toLowerCase())||command.name==='readonly');
   if(setup){manager.setupDebt++;manager.row().redis++;return send(command,...rest);}
   const c=manager.context.getStore();if(c?.bypass)return send(command,...rest);
   const cost=manager.cost(command);if(!cost)return send(command,...rest);
   const keys=(command.args||[]).slice(0,3).map(String);
   const priority:Priority=c?.priority==='optional'?'optional':c?.priority==='critical'||keys.some((x:string)=>/^(cd:|upstash:|base:|sharepoint:|metricas:|caixas:importacao:pendentes:)/.test(x))?'critical':'normal';
   // ioredis pipelines must keep their stream writer; reserve before enqueueing, propagate refusal to the command promise.
   void manager.take(cost,priority).then(()=>{manager.row().redis+=cost;try{send(command,...rest);}catch(error){command.reject(error);}},error=>command.reject(error));
   return command.promise;
  };
 }
 async refreshProvider(){
  if(!this.client||this.providerRead||this.clock()-this.providerSample<300_000)return;
  this.providerSample=this.clock();this.providerRead=(async()=>{
   try{
    const [memory,stats]=await Promise.all([this.client.info('memory'),this.client.info('stats')]);
    const fields:Record<string,string>={};for(const line of (memory+'\n'+stats).split(/\r?\n/)){const i=line.indexOf(':');if(i>0)fields[line.slice(0,i)]=line.slice(i+1);}
    this.provider={at:new Date(this.clock()).toISOString(),usedMemory:Number(fields.used_memory)||null,maxMemory:Number(fields.maxmemory)||null,evictedKeys:fields.evicted_keys===undefined?null:Number(fields.evicted_keys),policy:fields.maxmemory_policy||null};
   }catch{/* Metrics never override durable data or open a fallback database. */}
  })();try{await this.providerRead;}finally{this.providerRead=null;}
 }
 assertRedisCapacity(additionalBytes:number){
  const p=this.provider;if(p?.usedMemory&&p?.maxMemory&&p.usedMemory+additionalBytes>p.maxMemory*.8)throw budgetError('REDIS_MEMORY_RESERVE');
 }
 async firestore<T>(kind:'reads'|'writes'|'deletes',count:number,fn:()=>Promise<T>):Promise<T>{
  // Isolated CI emulator only: no Redis reservation ledger exists in this sandbox.
  // Never bypass production accounting or allow a non-loopback emulator host.
  if(this.env.CI==='true'&&
     this.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:18082'&&
     this.env.GCLOUD_PROJECT==='demo-firestore-only'&&
     this.env.FIRESTORE_BACKEND_PROJECT_ID!=='cd-produtividade'&&
     this.env.FIRESTORE_BACKEND_TARGET!=='cd-produtividade'){
   if(!Number.isSafeInteger(count)||count<1)throw budgetError('FIRESTORE_UNBOUNDED');
   return fn();
  }
  if(this.env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'&&this.env.REDIS_PRIMARY_TEMPORARY!=='true'){
   if(!Number.isSafeInteger(count)||count<1)throw budgetError('FIRESTORE_UNBOUNDED');
   if(this.clock()<this.firestoreOpenUntil)throw budgetError('FIRESTORE_CIRCUIT_OPEN');
   const day=this.firebaseDay();
   const reserve=this.firebaseLock.then(async()=>{
    if(this.firebaseDay()!==day)throw budgetError('FIRESTORE_DAY_CHANGED');
    if(this.firebaseLedger.day!==day){this.firebaseLedger={day,reads:0,writes:0,deletes:0};this.firebaseLease={day,reads:0,writes:0,deletes:0};}
    // Previously committed credits remain charged to the durable daily ledger.
    // A stale provider measurement can never authorize a new block.
    if(this.firebaseLease[kind]>=count){this.firebaseLease[kind]-=count;return;}
    const measured=this.measuredFirestoreBaseline(day);
    const inherited=this.inheritedFirestoreBudget?.day===day;
    const applicationOnly=!measured&&!inherited&&applicationBudgetEnabled(this.env);
    if(!applicationOnly&&(kind==='deletes'?!measured:!measured&&!inherited))throw budgetError('FIRESTORE_USAGE_UNKNOWN');
    if(!this.firestoreReservationStore)throw budgetError('FIRESTORE_LEDGER_UNAVAILABLE');
    const limits={reads:integer(this.env.FIRESTORE_DAILY_READ_LIMIT,50000,1,50000),writes:integer(this.env.FIRESTORE_DAILY_WRITE_LIMIT,20000,1,20000),deletes:integer(this.env.FIRESTORE_DAILY_DELETE_LIMIT,20000,1,20000)};
    const baseline=applicationOnly?null:{reads:this.firebaseBaseline('reads',day),writes:this.firebaseBaseline('writes',day),deletes:this.firebaseBaseline('deletes',day)};
    const needed=count-this.firebaseLease[kind];
    let amount=Math.max(needed,kind==='reads'?128:32);
    const cap=applicationOnly?Math.min(applicationCaps[kind],Math.floor(limits[kind]*.9)):Math.floor(limits[kind]*.9);
    const reserved=applicationOnly&&this.applicationReserved?.day===day?this.applicationReserved.counts[kind]:this.firebaseLedger[kind];
    const locallyAvailable=cap-(baseline?.[kind]??0)-reserved-(kind==='reads'?8:kind==='writes'?2:0);
    amount=Math.min(amount,locallyAvailable);
    if(amount<needed)throw budgetError('FIRESTORE_BUDGET');
    const id=randomUUID();
    const receipt=await this.firestoreReservationStore({day,id,kind,amount,baseline,limits,scope:'operational',applicationOnly}) as any;
    if(applicationOnly){
     if(!receipt||receipt.replayed!==false||receipt.id!==id||receipt.day!==day||receipt.kind!==kind||receipt.amount!==amount||
        !(Object.keys(applicationCaps) as (keyof Counts)[]).every(k=>Number.isSafeInteger(receipt.reserved?.[k])&&
         receipt.reserved[k]>=(k===kind?amount:0)+(k==='reads'?8:k==='writes'?2:0)&&receipt.reserved[k]<=applicationCaps[k]))
       throw budgetError('FIRESTORE_LEDGER_INVALID');
     this.applicationReserved={day,counts:receipt.reserved};
     this.cachedAt=0;
    }
    if(this.firebaseDay()!==day)throw budgetError('FIRESTORE_DAY_CHANGED');
    this.firebaseLedger[kind]+=amount;this.firebaseLease[kind]+=amount-count;
   });
   this.firebaseLock=reserve.catch(()=>{});await reserve;
   const row=this.row();
   if(kind==='reads')row.firestoreReads+=count;
   else if(kind==='writes')row.firestoreWrites+=count;
   else row.firestoreDeletes+=count;
   try{
    const value=await fn();
    this.firestoreFailures=0;
    return value;
   }catch(error:any){
    const code=String(error?.code||'');
    if(/(?:^|\/)(resource-exhausted|unavailable|deadline-exceeded|internal)$/.test(code)){
     this.firestoreFailures++;
     this.firestoreOpenUntil=this.clock()+(code.endsWith('resource-exhausted')?6*3600000:Math.min(60000,1000*2**Math.min(this.firestoreFailures,6)));
    }
    throw error;
   }
  }
  if(this.env.REDIS_PRIMARY_TEMPORARY==='true')throw budgetError('FIRESTORE_SUSPENDED');
  if(this.clock()<this.firestoreOpenUntil)throw budgetError('FIRESTORE_CIRCUIT_OPEN');
  if(!Number.isSafeInteger(count)||count<1)throw budgetError('FIRESTORE_UNBOUNDED');
  // Reserve bounded daily credits in the durable ledger, amortizing Redis overhead.
  // Credits are not refunded on restart or uncertain SDK results; day rollover
  // discards them. A serialized lock prevents concurrent calls spending twice.
  const work=this.firebaseLock.then(async()=>{
   const p=this.periods(),day=this.firebaseDay();
   if(this.firebaseLease.day!==day){this.firebaseLease={day,reads:0,writes:0,deletes:0};this.firebaseLedger={day,reads:0,writes:0,deletes:0};}
   if(this.clock()<this.firestoreOpenUntil)throw budgetError('FIRESTORE_CIRCUIT_OPEN');
   const measured=this.measuredFirestoreBaseline(day),inherited=this.inheritedFirestoreBudget?.day===day;
   if(this.firebaseScope()&&!(kind!=='deletes'&&inherited)&&!measured){this.row().blocked++;throw budgetError('FIRESTORE_USAGE_UNKNOWN');}
   if(this.firebaseLease[kind]>=count){this.firebaseLease[kind]-=count;return;}
   if(!this.rawEval)throw budgetError('RESOURCE_LEDGER_UNAVAILABLE');
   // Keep the migration target fail-closed before spending process-local credits:
   // those credits cannot prove a fresh provider baseline after the window expires.
   const cap=kind==='reads'?integer(this.env.FIRESTORE_DAILY_READ_LIMIT,50000,1,50000):kind==='writes'?integer(this.env.FIRESTORE_DAILY_WRITE_LIMIT,20000,1,20000):integer(this.env.FIRESTORE_DAILY_DELETE_LIMIT,20000,1,20000);
   const baseline=this.firebaseBaseline(kind,day);
   const reserve=async(amount:number)=>{
    await this.take(11,'critical');
    const prefix='{gb-resource}:firebase'+this.firebaseScope();
    return this.context.run({feature:'resource-reservation',priority:'critical',bypass:true},()=>this.rawEval!(RESERVE_RESOURCE_BUDGET,2,prefix+':month:'+p.month,prefix+':day:'+day,kind,'0',String(baseline),String(amount),String(Number.MAX_SAFE_INTEGER),String(Math.floor(cap*.9))));
   };
   const needed=count-this.firebaseLease[kind];
   let amount=Math.max(needed,kind==='reads'?128:32);
   if(amount>Math.floor(cap*.9))amount=needed;
   let result=await reserve(amount);
   if(result?.[0]==='blocked'&&amount!==needed){amount=needed;result=await reserve(amount);}
   if(result?.[0]!=='reserved'){this.row().blocked++;throw budgetError('FIRESTORE_BUDGET');}
   if(this.firebaseDay()!==day)throw budgetError('FIRESTORE_DAY_CHANGED');
   this.firebaseLedger[kind]=Number(result[2]);this.firebaseLease[kind]+=amount-count;
  });
  this.firebaseLock=work.catch(()=>{});await work;
  const row=this.row();if(kind==='reads')row.firestoreReads+=count;else if(kind==='writes')row.firestoreWrites+=count;else row.firestoreDeletes+=count;
  try{const value=await fn();this.firestoreFailures=0;return value;}catch(error:any){const code=String(error?.code||'');if(/(?:^|\/)(resource-exhausted|unavailable|deadline-exceeded|internal)$/.test(code)){this.firestoreFailures++;this.firestoreOpenUntil=this.clock()+(code.endsWith('resource-exhausted')?6*3600000:Math.min(60000,1000*2**Math.min(this.firestoreFailures,6)));}throw error;}
 }
 snapshot(){
  const now=this.clock();if(this.cached&&now-this.cachedAt<5000)return this.cached;
  const p=this.periods(),base=this.baseline(),limits=this.limits('normal');const totals=[...this.rows.values()].reduce((a,b)=>({redis:a.redis+b.redis,redisReserved:a.redisReserved+b.redisReserved,firestoreReads:a.firestoreReads+b.firestoreReads,firestoreWrites:a.firestoreWrites+b.firestoreWrites,firestoreDeletes:a.firestoreDeletes+b.firestoreDeletes,blocked:a.blocked+b.blocked}),{redis:0,redisReserved:0,firestoreReads:0,firestoreWrites:0,firestoreDeletes:0,blocked:0});
  const cap=integer(this.env.REDIS_MONTHLY_COMMAND_LIMIT,500000,1000,500000);const used=base.month+(this.ledger.period.startsWith(p.month)?this.ledger.month:0);const hits=this.cacheHits,misses=this.cacheMisses;
  const warnings=[];if(!base.known)warnings.push('Consumo anterior e de outros clientes Redis não certificado. Configure a referência mensal antes da publicação.');if(this.memorySnapshot().level!=='normal')warnings.push('Pressão de RAM: caches descartáveis reduzidos.');if(base.known&&used>=400000)warnings.push('Redis acima de 80% do orçamento mensal.');
  if(!this.provider)warnings.push('Memória e eviction do Redis ainda não verificadas. Armazenamento não equivale a RAM.');else if(this.provider.evictedKeys>0)warnings.push('O provedor registrou evictions; verifique integridade antes de continuar.');
  const applicationOnly=applicationBudgetEnabled(this.env);
  if(applicationOnly)warnings.push('Limite próprio da aplicação ativo. O consumo global do Firestore é desconhecido.');
  const baselineDay=this.firebaseDay(),baselineKnown=this.firebaseBaselineKnown(baselineDay),measured=this.measuredFirestoreBaseline(baselineDay);
  this.cachedAt=now;return this.cached={at:new Date(now).toISOString(),scope:'Reservas preventivas e estimativas desta aplicação; não substituem a medição dos provedores.',primary:this.env.REDIS_PRIMARY_TEMPORARY==='true'?'Redis':'Firestore',memory:this.memorySnapshot(),redis:{monthlyLimit:integer(this.env.REDIS_MONTHLY_COMMAND_LIMIT,500000,1000,500000),baselineKnown:base.known,monthlyReserved:used,remaining:base.known?Math.max(0,cap-used):null,dailyReserved:this.ledger.period===p.day?this.ledger.day:0,dailyAllowance:limits.daily,criticalReserve:integer(this.env.REDIS_CRITICAL_RESERVE,25000),estimatedCommands:totals.redis,exhaustionDays:base.known&&this.ledger.day>0?Math.floor(Math.max(0,cap-used)/(this.ledger.day+base.day)):null},firestore:{applicationBudget:applicationOnly?{day:baselineDay,limits:applicationCaps,lastConfirmedReservations:this.applicationReserved?.day===baselineDay?this.applicationReserved.counts:null}:null,suspended:this.env.REDIS_PRIMARY_TEMPORARY==='true',readLimit:integer(this.env.FIRESTORE_DAILY_READ_LIMIT,50000),writeLimit:integer(this.env.FIRESTORE_DAILY_WRITE_LIMIT,20000),deleteLimit:integer(this.env.FIRESTORE_DAILY_DELETE_LIMIT,20000),readsReservedThisProcess:totals.firestoreReads,writesReservedThisProcess:totals.firestoreWrites,deletesReservedThisProcess:totals.firestoreDeletes,circuitOpenUntil:this.firestoreOpenUntil||null,quotaConfirmed:false,dailyBaselineKnown:baselineKnown,readsRemaining:baselineKnown?Math.max(0,integer(this.env.FIRESTORE_DAILY_READ_LIMIT,50000)-this.firebaseBaseline('reads',baselineDay)-this.firebaseLedger.reads):null,writesRemaining:baselineKnown?Math.max(0,integer(this.env.FIRESTORE_DAILY_WRITE_LIMIT,20000)-this.firebaseBaseline('writes',baselineDay)-this.firebaseLedger.writes):null,deletesRemaining:measured?Math.max(0,integer(this.env.FIRESTORE_DAILY_DELETE_LIMIT,20000)-this.firebaseBaseline('deletes',baselineDay)-this.firebaseLedger.deletes):null},provider:this.provider,sync:{pendingScope:'caixas complementares e inclusões Redis conhecidas; outros diários exigem conciliação',state:this.env.REDIS_PRIMARY_TEMPORARY==='true'?'suspensa; alterações preservadas no diário':'retomada incremental exige autorização separada',pendingChanges:this.pending},cache:{hits,misses,hitRate:hits+misses?hits/(hits+misses):null,avoidedLookups:hits},warnings,features:[...this.rows].map(([feature,counts])=>({feature,...counts}))};
 }
}
export const resourceBudget=new ResourceBudgetManager();
