import {createOperationalRepository,createFirestoreOperationalStorage} from '../server/firestoreOperationalRepository.ts';
import {buildAdministrativeRemovalReadinessReport} from '../server/firestoreAdministrativeReceiptPreflight.ts';

/** Explicit read-only diagnostic. No production deployment or writes. */
async function main(){
 if(process.env.FIRESTORE_ADMIN_REPORT_READONLY!=='true')
  throw Error('FIRESTORE_ADMIN_REPORT_EXPLICIT_OPT_IN_REQUIRED');
 const projectId=process.env.FIREBASE_PROJECT_ID;
 if(!projectId)throw Error('FIREBASE_PROJECT_ID_REQUIRED');
 if(!process.env.FIRESTORE_EMULATOR_HOST&&process.env.FIRESTORE_ADMIN_REPORT_LIVE_ACK!=='true')
  throw Error('FIRESTORE_ADMIN_REPORT_LIVE_ACK_REQUIRED');
 const {initializeApp,getApps}=await import('firebase/app');
 const {getFirestore,connectFirestoreEmulator}=await import('firebase/firestore');
 const app=getApps().find(item=>item.name==='administrative-readonly-report')||
  initializeApp({projectId,apiKey:process.env.FIREBASE_API_KEY||'readonly-report',
   appId:process.env.FIREBASE_APP_ID||'readonly-report'},'administrative-readonly-report');
 const db=getFirestore(app);
 if(process.env.FIRESTORE_EMULATOR_HOST){
  const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
  connectFirestoreEmulator(db,host,Number(port));
 }
 const report=await buildAdministrativeRemovalReadinessReport(
  createOperationalRepository(createFirestoreOperationalStorage(db)));
 process.stdout.write(JSON.stringify({projectId,source:process.env.FIRESTORE_EMULATOR_HOST?'emulator':'live',
  ...report},null,2)+'\n');
 if(!report.receiptCompatible||!report.indexCompatible||!report.auditCompatible)process.exitCode=2;
}
main().catch(error=>{
 process.stderr.write('REPORT_FAILED: '+(error instanceof Error?error.message:'UNKNOWN')+'\n');
 process.exitCode=1;
});
