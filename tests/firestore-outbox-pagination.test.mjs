import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

test('blocked first page does not starve later outbox events and cursor wraps',async()=>{
 const source=await build({entryPoints:['server/firestoreSharePointOutbox.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'local-firestore',setup(b){
  b.onResolve({filter:/^\.\/(firebase|firestoreBudget|sharepointContract)(\.ts)?$/},args=>({path:args.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path.includes('firestoreBudget')?`
   export const collection=()=>({}); export const doc=()=>({});
   export const getDocFromServer=async()=>({exists:()=>!!globalThis.__cursor,data:()=>({documentId:globalThis.__cursor})});
   export const setDoc=async(_,data)=>{globalThis.__cursor=data.documentId};
   export const query=(...args)=>args; export const limit=n=>({limit:n}); export const orderBy=()=>({}); export const documentId=()=>({}); export const startAfter=id=>({after:id});
   export const getDocsFromServer=async q=>{const after=q.find(x=>x?.after)?.after||'';const docs=globalThis.__events.filter(x=>x.id>after).slice(0,4).map(x=>({id:x.id,data:()=>({pedido:x.id,chave_evento:x.id,event:x})}));return {docs,empty:docs.length===0}};
  `:args.path.includes('sharepointContract')?'export const checkSharePointAck=()=>null;export const isOrderRejection=()=>false;':'export const getFirestoreDb=()=>({})',loader:'js'}));
 }}]});
 const {dispatchFirestoreOutbox}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].text).toString('base64'));
 globalThis.__events=Array.from({length:6},(_,i)=>({id:String(i+1)}));
 globalThis.__cursor='';
 const seen=[];
 try{
  for(let i=0;i<3;i++)await dispatchFirestoreOutbox('https://example.invalid',event=>{seen.push(event.id);return false});
  assert.deepEqual(seen,['1','2','3','4','5','6','1','2','3','4']);
 }finally{delete globalThis.__events;delete globalThis.__cursor;}
});
