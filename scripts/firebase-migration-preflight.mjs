import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,inMemoryPersistence,setPersistence,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {getFirestore,collection,getCountFromServer} from 'firebase/firestore';
import {target,migrationCredentials,migrationCollections} from './firebase-migration-target.mjs';
let app,auth;
try{
 const {apiKey,email,password,uid}=migrationCredentials();
 const {firestoreDatabaseId,...options}=target;
 app=initializeApp({...options,apiKey},'cd-migration-preflight');
 auth=getAuth(app);await setPersistence(auth,inMemoryPersistence);
 const {user}=await signInWithEmailAndPassword(auth,email,password);
 if(user.uid!==uid)throw Object.assign(Error('UID divergente'),{code:'migration/uid-mismatch'});
 const db=getFirestore(app,firestoreDatabaseId);
 const counts={};
 for(const name of migrationCollections)counts[name]=(await getCountFromServer(collection(db,name))).data().count;
 console.log(JSON.stringify({projectId:target.projectId,databaseId:firestoreDatabaseId,identityVerified:true,counts,empty:Object.values(counts).every(n=>n===0),writes:0},null,2));
}catch(error){console.error(JSON.stringify({status:'blocked',code:typeof error?.code==='string'&&/^[a-z0-9/_-]+$/i.test(error.code)?error.code:'migration/preflight-failed'}));process.exitCode=1;}
finally{if(auth)await signOut(auth).catch(()=>{});if(app)await deleteApp(app).catch(()=>{});}
