import test from 'node:test';
import assert from 'node:assert/strict';
import {planFreshLaunchDeletion} from '../server/firestoreLaunchDeletion.ts';
const row=(id,lote='a')=>({id,separador_id:'op',loteConfirmacaoId:lote,loteConfirmadoEm:'2026-01-01T00:00:00Z',pedido:id});
const time=(lote='a')=>({id:'time-'+lote,operadorId:'op',loteId:lote,loteExcluido:false});
test('deleting last launch marks corresponding time without mutating source',()=>{
 const launches=[row('a')],times=[time()];const plan=planFreshLaunchDeletion(launches,times,['a']);
 assert.equal(plan.remaining.length,0);assert.equal(plan.nextTimes[0].loteExcluido,true);assert.equal(times[0].loteExcluido,false);
});
test('partial lot deletion preserves its time',()=>{
 const plan=planFreshLaunchDeletion([row('a'),row('b')],[time()],['a']);
 assert.equal(plan.nextTimes[0].loteExcluido,false);assert.deepEqual(plan.remaining.map(x=>x.id),['b']);
});
test('missing time produces tombstone',()=>{
 const plan=planFreshLaunchDeletion([row('a')],[],['a']);
 assert.equal(plan.nextTimes.length,1);assert.equal(plan.nextTimes[0].loteExcluido,true);
});
test('invalid duplicated ids rejected',()=>assert.throws(()=>planFreshLaunchDeletion([],[],['a','a']),/INVALID_DELETE/));
test('unrelated times are preserved',()=>{
 const plan=planFreshLaunchDeletion([row('a')],[time('b')],['a']);
 assert.equal(plan.nextTimes[0].loteExcluido,false);assert.equal(plan.nextTimes[1].loteExcluido,true);
});
