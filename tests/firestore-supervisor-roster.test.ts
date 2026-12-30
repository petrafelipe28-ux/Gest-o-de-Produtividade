import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readStableSupervisorRoster,assertSupervisorDocumentIdentity,assertSupervisorRosterUnchanged} from '../server/firestoreSupervisorRoster.ts';

const admin={id:'sup_bootstrap_'+ 'a'.repeat(64),name:'Administrator',email:'admin@example.test',role:'administrador',passwordHash:'hash-a',passwordSalt:'salt-a'};
const other={id:'sup_other',name:'Existing supervisor',email:'other@example.test',role:'supervisor',passwordHash:'hash-b',passwordSalt:'salt-b'};

test('preserves every existing supervisor and credential in two read-only passes',async()=>{
 let calls=0;
 const rows=await readStableSupervisorRoster({list:async()=>{calls++;return calls===1?[admin,other]:[other,admin]}},admin);
 assert.equal(calls,2);
 assert.deepEqual(rows,[other,admin]);
});
test('fails closed if a supervisor is omitted between passes',async()=>{
 let calls=0;
 await assert.rejects(readStableSupervisorRoster({list:async()=>++calls===1?[admin,other]:[admin]},admin),/FIRESTORE_SUPERVISOR_ROSTER_CHANGED/);
});
test('rejects silently replacing bootstrap credentials',async()=>{
 await assert.rejects(readStableSupervisorRoster({list:async()=>[{...admin,passwordHash:'changed'},other]},admin),/FIRESTORE_SUPERVISOR_BOOTSTRAP_CONFLICT/);
});
test('rejects duplicate identity and normalized email',async()=>{
 await assert.rejects(readStableSupervisorRoster({list:async()=>[admin,{...other,email:'ADMIN@example.test'}]},admin),/FIRESTORE_SUPERVISOR_ROSTER_DUPLICATE/);
});
test('rejects missing or malformed credential records',async()=>{
 await assert.rejects(readStableSupervisorRoster({list:async()=>[admin,{...other,passwordSalt:''}]},admin),/FIRESTORE_SUPERVISOR_ROSTER_INVALID/);
 await assert.rejects(readStableSupervisorRoster({list:async()=>[]},admin),/FIRESTORE_SUPERVISOR_ROSTER_MISSING/);
});

test('Firestore document keys cannot conceal inconsistent stored supervisor ids',()=>{
 assert.deepEqual(assertSupervisorDocumentIdentity(admin.id,admin),admin);
 assert.throws(()=>assertSupervisorDocumentIdentity('different',admin),/FIRESTORE_SUPERVISOR_DOCUMENT_ID_MISMATCH/);
 assert.throws(()=>assertSupervisorDocumentIdentity(admin.id,{...admin,id:undefined}),/FIRESTORE_SUPERVISOR_DOCUMENT_ID_MISMATCH/);
});

test('final roster fence detects changes during unrelated operational recovery',async()=>{
 const original=[admin,other];
 let calls=0;
 const reader={list:async()=>++calls===1?[admin,other]:[admin,{...other,passwordHash:'changed'}]};
 await assert.rejects(assertSupervisorRosterUnchanged(reader,admin,original),/FIRESTORE_SUPERVISOR_ROSTER_CHANGED/);
});
test('final roster fence accepts identical complete accounts regardless of order or field order',async()=>{
 const original=[admin,other];
 const reordered=[{passwordSalt:other.passwordSalt,...other},admin];
 await assert.doesNotReject(assertSupervisorRosterUnchanged({list:async()=>reordered},admin,original));
});
