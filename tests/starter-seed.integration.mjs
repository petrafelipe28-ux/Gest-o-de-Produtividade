import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { doc, setDoc, terminate } from 'firebase/firestore';
import { getFirestoreDb, initializeFirestoreIdentity } from '../server/firebase.ts';
import { hashPassword } from '../server/authSecurity.ts';
import { getRedisClient } from '../server/redis.ts';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18082');
assert.deepEqual(JSON.parse(await readFile('firebase-applet-config.json','utf8')), {projectId:'demo-cd-validation',apiKey:'demo-api-key'});
await initializeFirestoreIdentity();
const db = getFirestoreDb();
try {
  for (const [id, name] of [['one','Operador Sintético'],['two','Segundo Operador Sintético'],['manager','Fixture Manager'],...Array.from({length:15}, (_,i)=>['scan-'+i,'Fixture Scanner '+i])]) {
    const manager = id === 'manager';
    const {hash,salt} = hashPassword(manager ? 'Fixture-manager-password' : 'Fixture-password-2026');
    await setDoc(doc(db,'supervisores','fixture-'+id),{
      id:'fixture-'+id, name, email:'fixture-'+id+'@example.invalid', cargo:manager?'Gestor Logístico':'Colaborador',
      turno:'Manhã', role:manager?'administrador':'supervisor', passwordHash:hash,passwordSalt:salt
    });
  }
  await setDoc(doc(db,'separadores','fixture-operator'),{id:'fixture-operator',nome:'Fixture Operator',ativo:true});
  await setDoc(doc(db,'produtos','fixture-product'),{id:'fixture-product',codigo:'FIXTURE',validade:'2026-12-31'});
  await setDoc(doc(db,'config','fixture'),{synthetic:true});
} finally {
  await terminate(db);
  getRedisClient()?.disconnect();
}
