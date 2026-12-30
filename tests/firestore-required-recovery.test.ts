import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalRepository,OPERATIONAL_COLLECTIONS,type OperationalCollection} from '../server/firestoreOperationalRepository.ts';

test('required recovery rejects missing data while accepting an explicitly stored empty snapshot',async()=>{
 const data=new Map<OperationalCollection,unknown>();
 const repo=createOperationalRepository({read:async c=>data.get(c)??null,compareAndSwap:async()=>false});
 for(const name of OPERATIONAL_COLLECTIONS)data.set(name,{revision:1,rows:[]});
 data.delete('lancamentos');
 await assert.rejects(Promise.all(OPERATIONAL_COLLECTIONS.map(name=>repo.loadRequired(name))),{code:'FIRESTORE_OPERATIONAL_REQUIRED_MISSING'});
 data.set('lancamentos',{revision:1,rows:[]});
 const recovered=await Promise.all(OPERATIONAL_COLLECTIONS.map(name=>repo.loadRequired(name)));
 assert.equal(recovered.length,OPERATIONAL_COLLECTIONS.length);
 assert.ok(recovered.every(snapshot=>snapshot.revision===1&&snapshot.rows.length===0));
 data.set('tempos_operacao',{revision:1,rows:null});
 await assert.rejects(repo.loadRequired('tempos_operacao'),/FIRESTORE_OPERATIONAL_CORRUPT/);
});
