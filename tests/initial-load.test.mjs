import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const source=await readFile('src/context/AppContext.tsx','utf8');
const start=source.indexOf('const fetchData = useCallback(async () => {');
const end=source.indexOf('\n  }, []);',start);
const fn=source.slice(start,end).replace('const fetchData = useCallback(', 'return ')+'\n  };';
const names=['isFetchingRef','fetch','setSeparadores','setLancamentos','setCaixasBase','setTotalCaixasBase','setIsCaixasBaseReady','setCaixasBaseStats','setSupervisores','setCurrentSupervisor','setTemposOciosos','setConfigTemposOperacao','fetchMetricasProdutividade','setIsLoading','FELIPE_PETRA_SUPERVISOR'];
const result=await build({stdin:{contents:`export function create(env:any){const {${names.join(',')}}=env;${fn}}`,loader:'ts'},format:'esm',write:false});
const {create}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const response=data=>({ok:true,json:async()=>data,clone(){return this;}});
function environment(fetch){const state={};const env={fetch,isFetchingRef:{current:false},FELIPE_PETRA_SUPERVISOR:{id:'admin'},fetchMetricasProdutividade:async()=>{state.metrics=true;}};
 for(const name of names.filter(n=>n.startsWith('set')))env[name]=value=>{state[name]=value;};return {env,state};}
test('slow boxes do not delay launches, names, configuration or metrics',async()=>{
 let finish;
 const {env,state}=environment(url=>{
  if(url.startsWith('/api/caixas_base'))return new Promise(r=>finish=r);
  if(url.startsWith('/api/separadores'))return Promise.resolve(response([{id:'s1',nome:'Ana'}]));
  if(url.includes('/config'))return Promise.resolve(response({limiarPausaProlongadaMinutos:60}));
  return Promise.resolve(response([{id:'l1'}]));
 });
 const pending=create(env)();await new Promise(r=>setImmediate(r));
 assert.equal(state.setLancamentos[0].id,'l1');assert.equal(state.setSeparadores[0].nome,'Ana');
 assert.equal(state.metrics,true);assert.equal(state.setIsCaixasBaseReady,undefined);
 finish(response({data:[],totalBase:24000}));await pending;
 assert.equal(state.setTotalCaixasBase,24000);assert.equal(env.isFetchingRef.current,false);
});
test('one failed route does not discard successful sections',async()=>{
 const {env,state}=environment(url=>url.startsWith('/api/caixas_base')?Promise.reject(Error('offline')):Promise.resolve(response([])));
 await create(env)();assert.deepEqual(state.setLancamentos,[]);assert.equal(state.setIsLoading,false);assert.equal(state.setIsCaixasBaseReady,undefined);
});
