import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireMaintenanceFence,recoverAbandonedMaintenanceFence} from '../server/firestoreManifestMaintenanceLock.ts';
function store(){
 const locks=new Map();const audit=[];
 return {audit,
  acquire:async(c,t)=>{if(locks.get(c))return false;locks.set(c,t);return true;},
  verify:async(c,t)=>locks.get(c)===t,
  release:async(c,t)=>{if(locks.get(c)!==t)return false;locks.delete(c);return true;},
  recover:async(c,old,next,record)=>{if(locks.get(c)!==old)return false;locks.set(c,next);audit.push(record);return true;}
 };
}
const opts=(token,extra={})=>({collection:'lancamentos',expectedToken:token,operator:'admin',reason:'instancia encerrada e operacoes drenadas',globallyQuiescent:true,inFlightOperationsDrained:true,...extra});
test('supervised recovery rotates token and invalidates old owner',async()=>{
 const s=store();const old=await acquireMaintenanceFence(s,'lancamentos');
 const next=await recoverAbandonedMaintenanceFence(s,opts(old));
 assert.notEqual(next,old);assert.equal(await s.verify('lancamentos',old),false);
 assert.equal(await s.release('lancamentos',old),false);
 assert.equal(await s.verify('lancamentos',next),true);
 assert.equal(s.audit.length,1);assert.equal(s.audit[0].operator,'admin');
 assert.equal(await s.release('lancamentos',next),true);
});
test('refuses recovery without quiescence and drained in-flight operations',async()=>{
 const s=store();const old=await acquireMaintenanceFence(s,'lancamentos');
 for(const override of [{globallyQuiescent:false},{inFlightOperationsDrained:false}])
  await assert.rejects(recoverAbandonedMaintenanceFence(s,opts(old,override)),/REQUIRES_QUIESCENCE/);
 assert.equal(await s.verify('lancamentos',old),true);
});
test('stale observer cannot overwrite newer recovered owner',async()=>{
 const s=store();const old=await acquireMaintenanceFence(s,'lancamentos');
 const next=await recoverAbandonedMaintenanceFence(s,opts(old));
 await assert.rejects(recoverAbandonedMaintenanceFence(s,opts(old)),/STALE_TOKEN/);
 assert.equal(await s.verify('lancamentos',next),true);
});
test('invalid recovery metadata and missing store support fail closed',async()=>{
 const s=store();const old=await acquireMaintenanceFence(s,'lancamentos');
 await assert.rejects(recoverAbandonedMaintenanceFence(s,opts(old,{operator:' '})),/INVALID_RECOVERY/);
 await assert.rejects(recoverAbandonedMaintenanceFence(s,opts(old,{expectedToken:'wrong'})),/INVALID_RECOVERY/);
 await assert.rejects(recoverAbandonedMaintenanceFence({acquire:s.acquire,verify:s.verify,release:s.release},opts(old)),/UNSUPPORTED/);
});
