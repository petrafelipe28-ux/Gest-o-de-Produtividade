import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileBootstrapBoxes} from '../server/firestoreBootstrapBoxes.ts';

const a={id:'1',caixa:'CX1',pedido:'P1',itens:1};
const b={id:'2',caixa:'CX2',pedido:'P2',itens:2};

test('empty operational boxes accept verified candidate rows',()=>{
 assert.deepEqual(reconcileBootstrapBoxes([], [a,b]),[a,b]);
});
test('matching operational boxes remain authoritative regardless of order',()=>{
 assert.deepEqual(reconcileBootstrapBoxes([b,a],[a,b]),[b,a]);
});
test('candidate cannot overwrite or remove operational boxes',()=>{
 assert.throws(()=>reconcileBootstrapBoxes([a],[{...a,itens:2}]),/FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT/);
 assert.throws(()=>reconcileBootstrapBoxes([a,b],[a]),/FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT/);
 assert.throws(()=>reconcileBootstrapBoxes([a],[a,b]),/FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT/);
});
test('duplicate IDs fail closed in candidate or operational data',()=>{
 assert.throws(()=>reconcileBootstrapBoxes([],[a,a]),/FIRESTORE_BOX_CANDIDATE_INVALID/);
 assert.throws(()=>reconcileBootstrapBoxes([a,a],[a]),/FIRESTORE_BOX_CANDIDATE_OPERATIONAL_CONFLICT/);
});

test('matching box content ignores object key ordering',()=>{
 const rearranged={pedido:'P1',itens:1,caixa:'CX1',id:'1'};
 assert.deepEqual(reconcileBootstrapBoxes([a],[rearranged]),[a]);
});
