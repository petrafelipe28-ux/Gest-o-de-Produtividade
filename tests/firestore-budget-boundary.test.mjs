import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
let calls=0,reserved=[];globalThis.__sdkBudget={reserve:async(kind,count,fn)=>{reserved.push({kind,count});return fn();},called:()=>{calls++;return Promise.resolve({ok:true});}};
const bundle=await build({entryPoints:['server/firestoreBudget.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'isolated-sdk-boundary',setup(b){
 b.onLoad({filter:/server[\\/]resourceBudgetManager\.ts$/},()=>({loader:'js',contents:'export const resourceBudget={firestore:(...a)=>globalThis.__sdkBudget.reserve(...a)};'}));
 b.onResolve({filter:/^firebase\/firestore$/},()=>({path:'sdk',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({loader:'js',contents:`
 const called=()=>globalThis.__sdkBudget.called();
 export const doc=(firestore,...segments)=>({firestore,path:segments.join('/')});
 export const getDoc=called,getDocFromServer=called,getDocs=called,getDocsFromServer=called,getCountFromServer=called,setDoc=called,deleteDoc=called;
 export const writeBatch=()=>({set(){},update(){},delete(){},commit:called});
 export const runTransaction=async(_,callback)=>{const result=await callback({get:called,set(){},update(){},delete(){}});await called();return result;};
 `}));
}}]});const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
test('unbounded and over-limit queries never reach the SDK; bounded queries reserve their upper limit',async()=>{
 calls=0;reserved=[];assert.throws(()=>api.getDocs({}),{code:'FIRESTORE_UNBOUNDED'});assert.throws(()=>api.getDocs({_query:{limit:1001}}),{code:'FIRESTORE_UNBOUNDED'});assert.equal(calls,0);
 await api.getDocs({_query:{limit:500}});assert.deepEqual(reserved,[{kind:'reads',count:500}]);assert.equal(calls,1);
});
test('batch and transaction writes reserve capacity before any commit',async()=>{
 calls=0;reserved=[];const b=api.writeBatch({});b.set({},{}).delete({});await b.commit();assert.deepEqual(reserved,[{kind:'writes',count:1},{kind:'deletes',count:1}]);assert.equal(calls,1);
 reserved=[];await api.runTransaction({},async tx=>{await tx.get({});tx.set({},{});tx.delete({});return 'ok';});assert.deepEqual(reserved,[{kind:'reads',count:1},{kind:'writes',count:1},{kind:'deletes',count:1}]);
 reserved=[];await api.deleteDoc({firestore:{}});assert.deepEqual(reserved,[{kind:'deletes',count:1}]);
});
test('denied reservation never calls SDK writes',async()=>{
 calls=0;const previous=globalThis.__sdkBudget.reserve;try{globalThis.__sdkBudget.reserve=async()=>{throw Object.assign(Error('quota'),{code:'FIRESTORE_BUDGET'});};const b=api.writeBatch({});b.set({},{});await assert.rejects(b.commit(),{code:'FIRESTORE_BUDGET'});assert.equal(calls,0);}finally{globalThis.__sdkBudget.reserve=previous;}
});
