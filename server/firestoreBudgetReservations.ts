import {doc,runTransaction,type Firestore} from 'firebase/firestore';

type Kind='reads'|'writes'|'deletes';
type Counts=Record<Kind,number>;
type Request={day:string;id:string;kind:Kind;amount:number;baseline:Counts;limits:Counts;scope:'operational'|'migration'};
const keys:Kind[]=['reads','writes','deletes'];
const valid=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
const fail=(code:string)=>Object.assign(Error('Reserva Firestore indisponível ou inválida.'),{code});

/** SDK boundary deliberately bypasses resourceBudget.firestore to avoid recursion.
 * A reservation can be retried using the same ID; abandoned reservations are
 * never refunded. External callers and failed transactions are not measured. */
export async function reserveFirestoreBudget(db:Firestore,request:Request){
 const {day,id,kind,amount,baseline,limits,scope}=request;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^[a-f0-9-]{16,64}$/.test(id)||!keys.includes(kind)||!Number.isSafeInteger(amount)||amount<1||!['operational','migration'].includes(scope)||keys.some(k=>!valid(baseline[k])||!valid(limits[k])||limits[k]<1))throw fail('FIRESTORE_RESERVATION_INVALID');
 // Both migration and runtime serialize against the same day document.
 const ledger=doc(db,'_migration_budgets',day),receipt=doc(db,'_migration_budgets','reservation-'+day+'-'+id);
 return runTransaction(db,async tx=>{
  const [existing,snapshot]=await Promise.all([tx.get(receipt),tx.get(ledger)]);
  if(existing.exists()){
   const old=existing.data();
   if(old.day!==day||old.id!==id||old.kind!==kind||old.amount!==amount||old.scope!==scope)throw fail('FIRESTORE_RESERVATION_CONFLICT');
   return {replayed:true,id,day,kind,amount};
  }
  const current=snapshot.exists()?snapshot.data():{day,reads:0,writes:0,deletes:0,readsBaseline:baseline.reads,writesBaseline:baseline.writes,deletesBaseline:baseline.deletes};
  if(current.day!==day||!valid(current.reads)||!valid(current.writes)||!valid(current.deletes??0)||!valid(current.readsBaseline)||!valid(current.writesBaseline))throw fail('FIRESTORE_LEDGER_INVALID');
  if(current.deletesBaseline!==undefined&&!valid(current.deletesBaseline))throw fail('FIRESTORE_LEDGER_INVALID');
  // Never subtract prior reservations on refresh: a provider measurement may
  // already include them, so deliberately double-count rather than refund.
  const effective={reads:Math.max(current.readsBaseline,baseline.reads),writes:Math.max(current.writesBaseline,baseline.writes),deletes:Math.max(current.deletesBaseline??0,baseline.deletes)};
  // Reserve additional budget for this transaction and one ambiguity lookup.
  // Failed retries and other clients require separate provider headroom.
  const charge={reads:8,writes:2,deletes:0};charge[kind]+=amount;
  for(const k of keys)if(Number(current[k]??0)+effective[k]+charge[k]>Math.floor(limits[k]*0.9))throw fail('FIRESTORE_BUDGET');
  const next={...current,reads:current.reads+charge.reads,writes:current.writes+charge.writes,deletes:(current.deletes??0)+charge.deletes,readsBaseline:effective.reads,writesBaseline:effective.writes,deletesBaseline:effective.deletes};
  tx.set(ledger,next);tx.set(receipt,{day,id,kind,amount,scope});
  return {replayed:false,id,day,kind,amount};
 },{maxAttempts:1});
}
