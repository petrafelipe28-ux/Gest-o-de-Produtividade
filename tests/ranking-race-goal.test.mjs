import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const dir=await mkdtemp(join(process.cwd(),'tests','.ranking-goal-'));
after(()=>rm(dir,{recursive:true,force:true}));
await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {RankingRace} from './src/components/RankingRace';export const render=summary=>renderToStaticMarkup(React.createElement(RankingRace,{summary,loading:false,error:null,onSelect:()=>{}}));`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'node',format:'cjs',packages:'external',outfile:join(dir,'view.cjs'),plugins:[{name:'ignore-css',setup(b){b.onLoad({filter:/\.css$/},()=>({contents:'',loader:'css'}));}}]});
const {render}=createRequire(import.meta.url)(join(dir,'view.cjs'));
const summary=n=>({items:[{separador_id:'synthetic',separador_nome:'TESTE',posicao:1,total_pedidos:n,total_itens:n,score:0.5}],totalPedidos:n,totalItens:n,periodo:'Teste'});
test('race finish and progress use 225 orders and mark the goal exactly at 225',()=>{
 const before=render(summary(224)),at=render(summary(225)),above=render(summary(300));
 for(const html of [before,at,above]){assert.match(html,/Meta individual: 225 pedidos/);assert.match(html,/linha quadriculada marca 225 pedidos/);}
 assert.doesNotMatch(before,/class="petra-race__goal-reached"/);
 assert.match(at,/class="petra-race__goal-reached"/);assert.match(above,/class="petra-race__goal-reached"/);
 const value=(html,name)=>Number(html.match(new RegExp(`--race-${name}:([0-9.]+)`))?.[1]);
 assert(value(before,'progress')<value(before,'goal'));assert.equal(value(at,'progress'),value(at,'goal'));assert(value(above,'progress')>value(above,'goal'));
});
