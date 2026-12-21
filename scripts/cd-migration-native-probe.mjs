// Native Node SDK canary. Synthetic, underscore-prefixed IDs only; never touches operational rows.
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,setPersistence,inMemoryPersistence,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {getFirestore,doc,getDocFromServer,runTransaction,terminate} from 'firebase/firestore';
import {randomUUID} from 'node:crypto';
const e=process.env,project='cd-produtividade',uid='PLBc4nourMW6OsxipJWzVPop3Qg2';
if(!process.argv.includes('--canary')||e.CD_MIGRATION_CAPTURE_AUTHORIZED!=='yes')throw Error('authorization_required');
let app,db,step='configuration',created=false;const id='_migration_probe_'+randomUUID(),nonce=randomUUID();
function safe(error){const c=String(error?.code||'unknown');return /^[a-zA-Z0-9_/-]{1,100}$/.test(c)?c:'redacted';}
try{
 if(!e.CD_MIGRATION_FIREBASE_API_KEY||!e.CD_MIGRATION_FIREBASE_EMAIL||!e.CD_MIGRATION_FIREBASE_PASSWORD)throw Error('credentials_missing');
 app=initializeApp({projectId:project,apiKey:e.CD_MIGRATION_FIREBASE_API_KEY,authDomain:project+'.firebaseapp.com'},id);db=getFirestore(app);const auth=getAuth(app);
 step='persistence';await setPersistence(auth,inMemoryPersistence);step='sign_in';const {user}=await signInWithEmailAndPassword(auth,e.CD_MIGRATION_FIREBASE_EMAIL,e.CD_MIGRATION_FIREBASE_PASSWORD);
 if(user.uid!==uid)throw Error('identity_mismatch');step='token_refresh';const token=await user.getIdToken(true),claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));if(claims.aud!==project||claims.sub!==uid)throw Error('token_mismatch');
 step='authenticated_read';await getDocFromServer(doc(db,'config','caixas_base_revision'));
 const now=new Date().toISOString();const records=[
 ['_migration_checks',{kind:'synthetic-native-sdk',nonce}],
 ['_canonical_caixas_snapshots',{kind:'synthetic-native-sdk',nonce}],['_launch_snapshots',{kind:'synthetic-native-sdk',nonce}],['lancamentos_changes',{sequence:0,items:[],deletedIds:[],nonce}],
 ['caixas_base',{id,caixa:id,pedido:id,itens:1,nonce}],
 ['lancamentos',{id,caixa:id,pedido:'',itens:0,pedidoPendente:true,separador_id:id,data:now,nonce}],
 ['config',{nonce,kind:'synthetic-native-sdk'}],
 ['_migration_budgets',{nonce,kind:'synthetic-native-sdk'}]
 ];
 step='canonical_path_create';await runTransaction(db,async tx=>{const existing=await Promise.all(records.map(([c])=>tx.get(doc(db,c,id))));if(existing.some(x=>x.exists()))throw Error('synthetic_collision');records.forEach(([c,data])=>tx.set(doc(db,c,id),data));});created=true;
 step='canonical_path_readback';for(const [c] of records){const saved=await getDocFromServer(doc(db,c,id));if(!saved.exists()||saved.data().nonce!==nonce)throw Error('synthetic_readback_failed');}
 step='conditional_synthetic_cleanup';await runTransaction(db,async tx=>{const saved=await Promise.all(records.map(([c])=>tx.get(doc(db,c,id))));if(saved.some(s=>!s.exists()||s.data().nonce!==nonce))throw Error('synthetic_cleanup_ownership');records.forEach(([c])=>tx.delete(doc(db,c,id)));});created=false;
 await signOut(auth);console.log(JSON.stringify({status:'native_sdk_canary_pass',node:process.version,project,identityValidated:true,forcedRefreshValidated:true,realNinetyMinuteCycle:false,canonicalPaths:records.length,syntheticWrites:records.length,syntheticDeletes:records.length,redisCommands:0,operationalWrites:0}));
}catch(error){console.error(JSON.stringify({status:'native_sdk_canary_failed',step,code:safe(error),syntheticCleanupPending:created,syntheticId:created?id:undefined}));process.exitCode=1;}
finally{if(db)await terminate(db);if(app)await deleteApp(app);}
