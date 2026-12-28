// Emulator-only bootstrap. Production is intentionally unavailable until all
// supervisor writers participate in the same initialization fence.
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,collection,doc,getDocsFromServer,limit,query,runTransaction} from 'firebase/firestore';
import {hashPassword,verifyPassword} from '../server/authSecurity';

const backendUid='PLBc4nourMW6OsxipJWzVPop3Qg2';
async function main(){
 const e=process.env;
 if(e.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:18082'||e.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:19099'||e.FIRESTORE_BOOTSTRAP_PROJECT!=='demo-cd-validation')throw Error('emulator_required');
 const name=e.CD_BOOTSTRAP_NAME?.trim(),email=e.CD_BOOTSTRAP_EMAIL?.trim().toLowerCase(),password=e.CD_BOOTSTRAP_PASSWORD;
 if(!name||!email||!password||password.trim().length<4||!e.CD_BOOTSTRAP_BACKEND_EMAIL||!e.CD_BOOTSTRAP_BACKEND_PASSWORD)throw Error('bootstrap_input_required');
 const app=initializeApp({projectId:'demo-cd-validation',apiKey:'emulator-only',authDomain:'demo-cd-validation.firebaseapp.com'});
 const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});
 const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',18082);
 try{
  const identity=await signInWithEmailAndPassword(auth,e.CD_BOOTSTRAP_BACKEND_EMAIL,e.CD_BOOTSTRAP_BACKEND_PASSWORD);
  if(identity.user.uid!==backendUid)throw Error('bootstrap_identity_denied');
  const id='sup_bootstrap_'+createHash('sha256').update(email).digest('hex');
  const marker=doc(db,'config','firestore_only_bootstrap_v1'),ref=doc(db,'supervisores',id);
  const existing=await getDocsFromServer(query(collection(db,'supervisores'),limit(1)));
  const {hash,salt}=hashPassword(password);
  const result=await runTransaction(db,async tx=>{
   const [m,user]=await Promise.all([tx.get(marker),tx.get(ref)]);
   if(m.exists()){
    if(m.data().supervisorId!==id||!user.exists()||user.data().email!==email||user.data().name!==name||!verifyPassword(password,user.data().passwordHash,user.data().passwordSalt))throw Error('bootstrap_already_completed');
    return 'already_initialized';
   }
   if(!existing.empty||user.exists())throw Error('existing_supervisors_require_review');
   tx.set(ref,{id,name,email,cargo:'Administrador Geral de Operações',turno:'Geral',avatarColor:'#6366f1',role:'administrador',passwordHash:hash,passwordSalt:salt,createdAt:new Date().toISOString()});
   tx.set(marker,{version:1,supervisorId:id,createdAt:new Date().toISOString()});
   return 'created';
  });
  console.log(JSON.stringify({status:result,environment:'emulator',productionWrites:0}));
 }finally{await signOut(auth);await deleteApp(app);}
}
main().catch(error=>{const safe=new Set(['emulator_required','bootstrap_input_required','bootstrap_identity_denied','bootstrap_already_completed','existing_supervisors_require_review']);console.error(safe.has(error?.message)?error.message:'bootstrap_failed');process.exitCode=1;});
