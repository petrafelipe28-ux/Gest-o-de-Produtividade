import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
test('Firestore-only guard precedes Redis client construction',async()=>{
 const source=await readFile('server/redis.ts','utf8'),start=source.indexOf('export function getRedisClient()');
 const guard=source.indexOf('if(firestoreOnlyRequested())return null;',start),construct=source.indexOf('new Redis(',start);
 assert(start>=0&&guard>start&&guard<construct);
 const end=source.indexOf('// Inicializa a conexão',start);assert(end>construct);
 const config=await readFile('server/firestoreOnlyConfig.ts','utf8');
 const code=config+'\nlet redisClient=null; const firebasePrimaryTarget=()=>false; class Redis {constructor(){globalThis.__redisOnlySpy++}};\n'+source.slice(start,end);
 const result=await transform(code,{loader:'ts',format:'esm'}),previous=process.env.FIRESTORE_ONLY;
 try{
  process.env.FIRESTORE_ONLY='true';globalThis.__redisOnlySpy=0;
  const api=await import('data:text/javascript;base64,'+Buffer.from(result.code).toString('base64'));
  assert.equal(api.getRedisClient(),null);assert.equal(globalThis.__redisOnlySpy,0);
  process.env.FIRESTORE_ONLY='TRUE';assert.throws(()=>api.getRedisClient(),{code:'FIRESTORE_ONLY_CONFIGURATION_INVALID'});assert.equal(globalThis.__redisOnlySpy,0);
 }finally{if(previous===undefined)delete process.env.FIRESTORE_ONLY;else process.env.FIRESTORE_ONLY=previous;delete globalThis.__redisOnlySpy;}
});
test('unfinished empty-database mode fails before backend initialization or listener',async()=>{
 const source=await readFile('server.ts','utf8'),start=source.indexOf('async function startServer()');
 const guard=source.indexOf('assertFirestoreOnlyStartupSafe()',start),identity=source.indexOf("runStartupStage('firebase_identity'",start),listener=source.indexOf('app.listen(',start);
 assert(start>=0&&guard>start&&guard<identity&&guard<listener);
});
