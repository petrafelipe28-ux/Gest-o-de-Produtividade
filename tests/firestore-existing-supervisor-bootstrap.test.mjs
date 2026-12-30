import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existingSupervisorBootstrapDigest,readFreshBootstrap} from '../server/firestoreFreshBootstrap.ts';

const admin={id:'sup_admin_existing',name:'Administrador',email:'admin@example.com',role:'administrador',passwordHash:'salted-hash-from-existing-record',passwordSalt:'existing-salt'};
const marker={version:2,supervisorId:admin.id,origin:'existing_supervisor_roster_v1',identityDigest:existingSupervisorBootstrapDigest(admin)};
const reader=(m=marker,row=admin)=>({marker:async()=>m,supervisor:async id=>id===admin.id?row:null});

test('bootstrap existing admin with matching immutable identity',async()=>{
 assert.deepEqual(await readFreshBootstrap(reader()),admin);
});
test('requires marker rather than creating new or default credentials',async()=>{
 await assert.rejects(readFreshBootstrap(reader(null)),{code:'FIRESTORE_BOOTSTRAP_REQUIRED'});
});
test('does not accept an arbitrary existing admin ID without v2 provenance',async()=>{
 await assert.rejects(readFreshBootstrap(reader({...marker,version:1})),{code:'FIRESTORE_BOOTSTRAP_REQUIRED'});
});
test('rejects changed credentials, name, or email',async()=>{
 for(const updates of [{passwordHash:'changed'},{passwordSalt:'changed'},{name:'changed'},{email:'changed@example.com'},{role:'operador'}]){
  await assert.rejects(readFreshBootstrap(reader(marker,{...admin,...updates})),{code:'FIRESTORE_BOOTSTRAP_INCONSISTENT'});
 }
});
test('rejects changed marker digest and invalid administrator ID',async()=>{
 await assert.rejects(readFreshBootstrap(reader({...marker,identityDigest:'f'.repeat(64)})),{code:'FIRESTORE_BOOTSTRAP_INCONSISTENT'});
 await assert.rejects(readFreshBootstrap(reader({...marker,supervisorId:'../../elsewhere'})),{code:'FIRESTORE_BOOTSTRAP_REQUIRED'});
});
test('read failure is not treated as empty database',async()=>{
 await assert.rejects(readFreshBootstrap({marker:async()=>marker,supervisor:async()=>{throw Error('network_failed');}}),/network_failed/);
});
