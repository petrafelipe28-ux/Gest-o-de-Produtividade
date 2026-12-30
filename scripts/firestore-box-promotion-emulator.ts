import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,getDocFromServer,runTransaction,terminate} from 'firebase/firestore';
import {planCompactBoxPromotion,publishBoxCandidateScalable,type PromotionStore} from '../server/firestoreBoxesPromotion.ts';

async function main(){
 const args=process.argv.slice(2),id=args.find(x=>x.startsWith('--compact-id='))?.slice(13),receipts=args.find(x=>x.startsWith('--overlay-receipts='))?.slice(19);
 if(args.some(x=>x!=='--commit-emulator'&&!x.startsWith('--compact-id=')&&!x.startsWith('--overlay-receipts='))||
    !id||!receipts||!/^\d+$/.test(receipts)||!Number.isSafeInteger(Number(receipts)))throw Error('PROMOTION_INVALID_ARGUMENT');
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'||process.env.FIREBASE_PROJECT_ID!=='demo-firestore-only')
  throw Error('PROMOTION_EMULATOR_REQUIRED');
 const app=initializeApp({projectId:'demo-firestore-only',apiKey:'emulator-only'},'boxes-promotion');
 const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',18082);
 const store:PromotionStore={
  async read(path){const snapshot=await getDocFromServer(doc(db,path));return snapshot.exists()?snapshot.data():null;},
  async transaction(fn){return runTransaction(db,async transaction=>fn({
   async read(path){const snapshot=await transaction.get(doc(db,path));return snapshot.exists()?snapshot.data():null;},
   create(path,value){transaction.set(doc(db,path),value as Record<string,unknown>);}
  }));}
 };
 try{
  const plan=await planCompactBoxPromotion(store,id,Number(receipts));
  const staged=args.includes('--commit-emulator')?await publishBoxCandidateScalable(store,plan):null;
  console.log(JSON.stringify({...plan.report,...staged,mode:staged?'emulator_staged_unverified':'dry_run',canonicalManifestPublished:false,productionActivated:false}));
 }finally{await terminate(db);await deleteApp(app);}
}
main().catch((error:unknown)=>{const code=error instanceof Error&&/^[A-Z_]+$/.test(error.message)?error.message:'PROMOTION_FAILED';console.error(code);process.exitCode=1;});
