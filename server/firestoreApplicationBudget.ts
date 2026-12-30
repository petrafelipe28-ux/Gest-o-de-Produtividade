import {assertFreshBootstrapTarget} from './firestoreFreshBootstrapTarget.ts';

export type Counts={reads:number;writes:number;deletes:number};
export const applicationCaps:Readonly<Counts>=Object.freeze({reads:10000,writes:4000,deletes:1000});
const kinds=['reads','writes','deletes'] as const;
const valid=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
const fail=(code:string)=>Object.assign(Error(code),{code,statusCode:503});

// Explicit alternative for a single Firestore-only deployment. Never infer
// provider usage from this ledger, or silently fall back on a stale measurement.
export function applicationBudgetEnabled(env:NodeJS.ProcessEnv){
 if(env.FIRESTORE_APP_BUDGET_MODE!=='bounded-v1'||env.FIRESTORE_ONLY!=='true'||
    env.REDIS_PRIMARY_TEMPORARY==='true'||env.FIRESTORE_BACKEND_TARGET!=='cd-produtividade'||
    env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST||
    env.FIRESTORE_USAGE_BASELINE_PROJECT!=='cd-produtividade'||
    ['FIRESTORE_USAGE_BASELINE_DAY','FIRESTORE_USAGE_BASELINE_AT','FIRESTORE_DAILY_READS_BASELINE',
     'FIRESTORE_DAILY_WRITES_BASELINE','FIRESTORE_DAILY_DELETES_BASELINE'].some(k=>env[k]!==undefined))return false;
 try{assertFreshBootstrapTarget(env);return true;}catch{return false;}
}

export type Reservation={
 day:string;id:string;kind:keyof Counts;amount:number;baseline:Counts|null;
 limits:Counts;scope:'operational'|'migration';applicationOnly?:boolean;
};
export function validateReservation(r:Reservation){
 const {day,id,kind,amount,baseline,limits,scope,applicationOnly}=r;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^[a-f0-9-]{16,64}$/.test(id)||!kinds.includes(kind)||
    !valid(amount)||amount<1||!['operational','migration'].includes(scope)||
    kinds.some(k=>!valid(limits[k])||limits[k]<1)||
    (applicationOnly?(scope!=='operational'||baseline!==null):(!baseline||kinds.some(k=>!valid(baseline[k])))))
  throw fail('FIRESTORE_RESERVATION_INVALID');
}

// This transition runs inside the transaction that creates the unique receipt.
// A null baseline explicitly records that global provider usage is unknown.
export function nextLedger(previous:Record<string,any>|undefined,request:Reservation){
 validateReservation(request);
 const {day,kind,amount,baseline,limits,applicationOnly}=request;
 const current=previous??{day,reads:0,writes:0,deletes:0,readsBaseline:baseline?.reads??null,
  writesBaseline:baseline?.writes??null,deletesBaseline:baseline?.deletes??null,applicationOnly:!!applicationOnly};
 const unknown=current.applicationOnly===true&&kinds.every(k=>current[k+'Baseline']===null);
 if(current.day!==day||!valid(current.reads)||!valid(current.writes)||
    !valid(current.deletes===undefined&&!current.applicationOnly?0:current.deletes)||
    (!unknown&&(!valid(current.readsBaseline)||!valid(current.writesBaseline)||
      (current.deletesBaseline!==undefined&&!valid(current.deletesBaseline)))))throw fail('FIRESTORE_LEDGER_INVALID');
 const charge={reads:8,writes:2,deletes:0};
 charge[kind]+=amount;
 const next:Record<string,any>={...current,applicationOnly:!!applicationOnly};
 for(const k of kinds){
  const key=k+'Baseline';
  const highWater=baseline?Math.max(current[key]??0,baseline[k]):unknown?null:(current[key]??0);
  const reserved=(current[k]??0)+charge[k];
  // Preserve the provider guard where a reference exists. Always count
  // former reservations, even across process restarts and mode changes.
  if(!valid(reserved)||reserved+(highWater??0)>Math.floor(limits[k]*0.9)||
     (applicationOnly&&reserved>applicationCaps[k]))throw fail('FIRESTORE_BUDGET');
  next[k]=reserved;
  next[key]=highWater;
 }
 return next;
}
