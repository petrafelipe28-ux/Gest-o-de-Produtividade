import {doc,runTransaction,type Firestore} from 'firebase/firestore';

import {validateReservation,nextLedger,type Reservation as Request} from './firestoreApplicationBudget.ts';
const fail=(code:string)=>Object.assign(Error('Reserva Firestore indisponível ou inválida.'),{code});

/** SDK boundary deliberately bypasses resourceBudget.firestore to avoid recursion.
 * A reservation can be retried using the same ID; abandoned reservations are
 * never refunded. External callers and failed transactions are not measured. */
export async function reserveFirestoreBudget(db:Firestore,request:Request){
 const {day,id,kind,amount,scope}=request;
 validateReservation(request);
 // Both migration and runtime serialize against the same day document.
 const ledger=doc(db,'_migration_budgets',day),receipt=doc(db,'_migration_budgets','reservation-'+day+'-'+id);
 return runTransaction(db,async tx=>{
  const [existing,snapshot]=await Promise.all([tx.get(receipt),tx.get(ledger)]);
  if(existing.exists()){
   const old=existing.data();
   if(old.day!==day||old.id!==id||old.kind!==kind||old.amount!==amount||old.scope!==scope)throw fail('FIRESTORE_RESERVATION_CONFLICT');
   return {replayed:true,id,day,kind,amount};
  }
  const next=nextLedger(snapshot.exists()?snapshot.data():undefined,request);
  tx.set(ledger,next);tx.set(receipt,{day,id,kind,amount,scope});
  return {replayed:false,id,day,kind,amount,reserved:{reads:next.reads,writes:next.writes,deletes:next.deletes}};
 },{maxAttempts:1});
}
