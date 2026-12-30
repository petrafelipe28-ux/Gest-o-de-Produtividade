import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireMaintenanceFence} from '../server/firestoreManifestMaintenanceLock.ts';
function store(){
 const locks=new Map();
 return {
  acquire:async(c,t)=>{if(locks.has(c))return false;locks.set(c,t);return true;},
  verify:async(c,t)=>locks.get(c)===t,
  release:async(c,t)=>{if(locks.get(c)!==t)return false;locks.delete(c);return true;}
 };
}
test('acquire returns a verifiable exclusive token',async()=>{
 const s=store();const token=await acquireMaintenanceFence(s,'lancamentos');
 assert.equal(await s.verify('lancamentos',token),true);
 await assert.rejects(acquireMaintenanceFence(s,'lancamentos'),/MAINTENANCE_LOCKED/);
 assert.equal(await s.release('lancamentos','other'),false);
 assert.equal(await s.verify('lancamentos',token),true);
 assert.equal(await s.release('lancamentos',token),true);
 assert.equal(await s.verify('lancamentos',token),false);
});
test('lock is scoped to collection and rejects malformed collection',async()=>{
 const s=store();await acquireMaintenanceFence(s,'lancamentos');
 const second=await acquireMaintenanceFence(s,'tempos_operacao');
 assert.equal(await s.verify('tempos_operacao',second),true);
 await assert.rejects(acquireMaintenanceFence(s,'../bad'),/INVALID_COLLECTION/);
});
