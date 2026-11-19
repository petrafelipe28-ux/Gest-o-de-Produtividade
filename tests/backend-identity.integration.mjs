import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDocFromServer, deleteDoc, terminate, collection, getCountFromServer } from 'firebase/firestore';
import { randomUUID } from 'node:crypto';
import { backupCollections } from '../scripts/firestore-backup.mjs';

const projectId = 'demo-cd-validation';
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:19099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18082');
const email = 'backend@example.invalid';
const password = 'Synthetic-server-credential-only-2026';
const identityPath = 'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1';
const create = async (addr, uid) => {
  const result = await fetch(identityPath + '/projects/' + projectId + '/accounts', {
    method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer owner'},
    body:JSON.stringify({email:addr, password, localId:uid})
  });
  assert.ok(result.ok, await result.clone().text());
  assert.equal((await result.json()).localId,uid);
};
await create(email, 'cd-emulator-backend');
await create('ordinary@example.invalid','ordinary-emulator-user');

const instances = [];
function client() {
  const app = initializeApp({projectId,apiKey:'demo-api-key'}, randomUUID());
  const auth = getAuth(app);
  connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});
  const db = getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',18082);
  instances.push({app,auth,db});
  return {auth,db};
}
const denied = {code:'permission-denied'};
try {
  const backend = client(), ordinary = client(), anonymous = client();
  await signInWithEmailAndPassword(backend.auth,email,password);
  await signInWithEmailAndPassword(ordinary.auth,'ordinary@example.invalid',password);
  const fixtures = {
    supervisores:{name:'Synthetic',email:'fixture@example.invalid'},
    separadores:{nome:'Synthetic',ativo:true},
    caixas_base:{caixa:'SYN',pedido:'TEST',itens:1},
    lancamentos:{caixa:'SYN',separador_id:'s1',itens:1,data:'2026-11-13'},
    tempos_ociosos:{separador_id:'s1',tipo:'Almoço',data:'2026-11-13',hora_inicio:'13:00',status:'em_andamento'},
    produtos:{codigo:'SYN',validade:'2026-11-13'},
    tempos_operacao:{synthetic:true},
    config:{synthetic:true},
    _cache_snapshots:{synthetic:true},
    reinicios_produtividade:{periodo:'diario',timestampReinicio:'2020-01-01T00:00:00.000Z',adminEmail:'fixture@example.invalid',tipoEscopo:'individual',colaboradoresAfetados:[]},
    exclusoes_metricas_antigas:{synthetic:true},
    caixas_base_changes:{synthetic:true},
    zeragens_metricas:{synthetic:true},
    estados_atividade:{status:'encerrado'},
  };
  assert.deepEqual(Object.keys(fixtures).sort(), [...backupCollections].sort());
  for (const [name, fixture] of Object.entries(fixtures)) {
    const ref = x => doc(x.db,name,'fixture-rules');
    await setDoc(ref(backend),fixture);
    assert.ok((await getDocFromServer(ref(backend))).exists());
    await setDoc(ref(backend),{ ...fixture, ruleCheck:true });
    assert.equal((await getDocFromServer(ref(backend))).data().ruleCheck, true);
    for (const outsider of [ordinary,anonymous]) {
      await assert.rejects(getDocFromServer(ref(outsider)),denied);
      await assert.rejects(getCountFromServer(collection(outsider.db,name)),denied);
      await assert.rejects(setDoc(ref(outsider),fixture),denied);
      await assert.rejects(deleteDoc(ref(outsider)),denied);
    }
    if (['reinicios_produtividade', 'caixas_base_changes', 'estados_atividade'].includes(name)) {
      await assert.rejects(deleteDoc(ref(backend)), denied);
    } else {
      await deleteDoc(ref(backend));
    }
  }
  await assert.rejects(setDoc(doc(backend.db,'caixas_base','invalid'), {itens:-1}),denied);
  await assert.rejects(setDoc(doc(backend.db,'unlisted','fixture'), {synthetic:true}),denied);
  const renewed = await backend.auth.currentUser.getIdTokenResult(true);
  assert.ok(Date.parse(renewed.expirationTime) > Date.now());
  await setDoc(doc(backend.db,'config','refresh-fixture'), {synthetic:true});
  assert.ok((await getDocFromServer(doc(backend.db,'config','refresh-fixture'))).exists());
  await deleteDoc(doc(backend.db,'config','refresh-fixture'));
  console.log('SDK renovou o token Firebase e manteve acesso após a renovação forçada.');
  await signOut(backend.auth);
  await assert.rejects(getDocFromServer(doc(backend.db,'config','fixture')),denied);
  console.log('Firebase Auth e Firestore: 14 coleções verificadas para UID técnico, anônimo e usuário comum; regras de formato e exclusão exercitadas.');
} finally {
  await Promise.all(instances.map(async ({app,db})=>{await terminate(db);await deleteApp(app);}));
}
