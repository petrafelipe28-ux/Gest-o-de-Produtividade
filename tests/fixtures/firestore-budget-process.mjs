import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {reserveFirestoreBudget} from '../../server/firestoreBudgetReservations.ts';
const env=await initializeTestEnvironment({projectId:'demo-cd-budget',firestore:{host:'127.0.0.1',port:18083}});
try{await (async context=>{
 const request={day:'2026-12-21',id:process.argv[2],kind:'reads',amount:128,baseline:{reads:0,writes:0,deletes:0},limits:{reads:50000,writes:20000,deletes:20000},scope:'operational'};
 let result;for(let attempt=0;attempt<10;attempt++){try{result=await reserveFirestoreBudget(context.firestore(),request);break;}catch(e){if(attempt===9)throw e;await new Promise(r=>setTimeout(r,40*(attempt+1)));}}
 if(process.argv[3]==='crash')process.kill(process.pid,'SIGKILL');
 process.stdout.write(JSON.stringify(result));
})(env.authenticatedContext('PLBc4nourMW6OsxipJWzVPop3Qg2'));}finally{await env.cleanup();}
