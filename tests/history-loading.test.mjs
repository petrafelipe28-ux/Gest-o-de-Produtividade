import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const source=await readFile('src/components/TempoOciosoView.tsx','utf8');
const a=source.indexOf('  const loadHistoricoBipes = useCallback(async () => {');
const b=source.indexOf('\n  }, [',a);
const fn=source.slice(a,b).replace('const loadHistoricoBipes = useCallback(', 'return ')+'\n};';
const names=['historicoRequestRef','setIsLoadingBipes','setErroBipes','setRelatorioBipes','getPeriodoHistoricoBipesDates','periodoBipes','customDataBipes','customInicioBipes','customFimBipes','fetchHistoricoBipes','filtroSeparadorBipes','setBipesResultKey','bipesFilterKey'];
const code=(await build({stdin:{contents:`export function create(env:any){const {${names}}=env;${fn}}`,loader:'ts'},format:'esm',write:false})).outputFiles[0].text;
const {create}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function env(fetch){const state={};const e={historicoRequestRef:{current:0},fetchHistoricoBipes:fetch,getPeriodoHistoricoBipesDates:()=>({}),filtroSeparadorBipes:'todos',bipesFilterKey:'today'};for(const n of names.filter(n=>n.startsWith('set')))e[n]=v=>state[n]=v;return {e,state};}
test('slow response clears previous report without publishing zeros',async()=>{let done;const {e,state}=env(()=>new Promise(r=>done=r));const p=create(e)();assert.equal(state.setIsLoadingBipes,true);assert.equal(state.setRelatorioBipes,null);done({separadores:[],totalLotesGeral:0});await p;assert.equal(state.setRelatorioBipes.totalLotesGeral,0);assert.equal(state.setIsLoadingBipes,false);});
test('failed request displays an error, never an invented empty report',async()=>{const {e,state}=env(async()=>null);await create(e)();assert.equal(state.setRelatorioBipes,null);assert.match(state.setErroBipes,/Não foi possível/);});
test('late response cannot replace a newer report',async()=>{const pending=[];const {e,state}=env(()=>new Promise(r=>pending.push(r)));const run=create(e);const first=run(),second=run();pending[1]({separadores:[],totalLotesGeral:2});await second;pending[0]({separadores:[],totalLotesGeral:1});await first;assert.equal(state.setRelatorioBipes.totalLotesGeral,2);});
