import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createIntervalExclusionsRepository,validateIntervalExclusions} from '../server/firestoreIntervalExclusions.ts';
const row=(id:string)=>({operadorId:'OP1',intervaloId:id,administradorId:'ADMIN',
 excluidoEm:'2026-12-30T13:00:00.000Z'});
function fixture(){
 let state:any=null;
 const repo=createIntervalExclusionsRepository({
  async read(){return state?structuredClone(state):null},
  async compareAndSwap(expected,next){
   if((state?.revision??0)!==expected)return false;
   state=structuredClone(next);return true;
  }
 });
 return {repo,get:()=>state,set:(v:unknown)=>{state=v}};
}
test('new installation loads empty ledger and persists an exclusion',async()=>{
 const f=fixture();
 assert.deepEqual(await f.repo.load(),{revision:0,rows:[]});
 const first=await f.repo.append([row('INT1')]);
 assert.equal(first.created,1);
 assert.equal(first.snapshot.revision,1);
 assert.deepEqual((await f.repo.load()).rows,[row('INT1')]);
 assert.equal((await f.repo.append([row('INT1')])).created,0);
 assert.equal((await f.repo.load()).revision,1);
});
test('append preserves existing intervals and deduplicates by operator and interval',async()=>{
 const f=fixture();await f.repo.append([row('INT1')]);
 const result=await f.repo.append([row('INT1'),row('INT2')]);
 assert.equal(result.created,1);
 assert.deepEqual(result.snapshot.rows,[row('INT1'),row('INT2')]);
});
test('stale concurrent update fails closed',async()=>{
 let state:any=null,once=false;
 const repo=createIntervalExclusionsRepository({
  async read(){return state?structuredClone(state):null},
  async compareAndSwap(expected,next){
   if(!once){once=true;state={revision:1,rows:[row('WINNER')]};}
   if(state.revision!==expected)return false;
   state=next;return true;
  }
 });
 await assert.rejects(repo.append([row('LOSER')]),{code:'FIRESTORE_EXCLUSIONS_CONFLICT'});
 assert.deepEqual(state.rows,[row('WINNER')]);
});
test('rejects corrupt or duplicated records and invalid writes',async()=>{
 assert.throws(()=>validateIntervalExclusions({revision:1,rows:[row('A'),row('A')]}),/CORRUPT/);
 const f=fixture();
 await assert.rejects(f.repo.append([row('A'),row('A')]),/INVALID_WRITE/);
 await assert.rejects(f.repo.append([{...row('BAD'),excluidoEm:'invalid'}]),/INVALID_WRITE/);
 f.set({revision:1,rows:[{...row('A'),operadorId:''}]});
 await assert.rejects(f.repo.load(),/CORRUPT/);
});
