import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdir,writeFile,rm} from 'node:fs/promises';
const directory=new URL('./.freshness-test-build/',import.meta.url);
await mkdir(directory,{recursive:true});
after(()=>rm(directory,{recursive:true,force:true}));
async function compile(entry,name){
  const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false});
  const file=new URL(name,directory);await writeFile(file,result.outputFiles[0].text);return import(file.href);
}
const {CaixasFreshness}=await compile('server/caixasFreshness.ts','freshness.mjs');
const {LatestRequest}=await compile('src/utils/latestRequest.ts','requests.mjs');

test('muitos leitores compartilham a validação e só voltam ao Firebase após quinze minutos',async()=>{
  let now=0,probes=0,validations=0;
  const sync=new CaixasFreshness({now:()=>now,probe:async()=>{probes++;return '1:stable';},reload:async validate=>{if(validate)validations++;return {revision:'1:stable',validated:validate};}});
  await Promise.all(Array.from({length:20},()=>sync.ensure()));
  assert.equal(probes,1);assert.equal(validations,1);
  now=4000;await sync.ensure(true);assert.equal(validations,1);
  now=5000;await sync.ensure();assert.equal(probes,2);assert.equal(validations,1);
  now=59000;await sync.ensure();assert.equal(validations,1);
  now=65000;await sync.ensure();assert.equal(validations,1);
  now=900000;await sync.ensure();assert.equal(validations,2);
});

test('revisão nova no Upstash recarrega cópia sem repetir validação Firebase',async()=>{
  let now=0,revision='1:old';const calls=[];
  const sync=new CaixasFreshness({now:()=>now,probe:async()=>revision,reload:async validate=>{calls.push(validate);return {revision,validated:validate};}});
  await sync.ensure();now=6000;revision='2:new';await sync.ensure();
  assert.deepEqual(calls,[true,false]);
});

test('falha tem backoff e nunca fica marcada como sincronização bem sucedida',async()=>{
  let now=0,calls=0,fail=true;
  const sync=new CaixasFreshness({now:()=>now,probe:async()=>null,reload:async()=>{calls++;if(fail)throw Error('offline');return {revision:'1:ok',validated:true};}});
  await assert.rejects(sync.ensure(),/offline/);
  now=10000;await assert.rejects(sync.ensure(),/offline/);assert.equal(calls,1);
  fail=false;now=61000;await sync.ensure();assert.equal(calls,2);
});

test('Recarregar explicitamente valida a fonte após a janela de chamadas repetidas',async()=>{
  let now=0;const calls=[];
  const sync=new CaixasFreshness({now:()=>now,probe:async()=> '1:same',reload:async validate=>{calls.push(validate);return{revision:'1:same',validated:validate};}});
  await sync.ensure();now=6000;await sync.ensure(true);assert.deepEqual(calls,[true]);
  now=300000;await sync.ensure(true);assert.deepEqual(calls,[true,true]);
});

test('resposta atrasada da busca anterior não substitui a página atual',async()=>{
  const gate=new LatestRequest();let finishOld;const applied=[];
  const old=gate.start();
  const pending=new Promise(resolve=>{finishOld=resolve;}).then(value=>{if(gate.isCurrent(old))applied.push(value);});
  const current=gate.start();if(gate.isCurrent(current))applied.push('pedido-atual');
  finishOld('busca-antiga');await pending;
  assert.deepEqual(applied,['pedido-atual']);
});


test('cópia divergente não repete leituras em cada atualização da tela e backup libera nova conferência', async()=>{
  let now=0,reads=0,broken=true;
  const sync=new CaixasFreshness({now:()=>now,probe:async()=>null,reload:async()=>{
    reads++;if(broken)throw Object.assign(Error('Cópia divergente'),{code:'CAIXAS_SNAPSHOT_MISMATCH'});
    return {revision:'1:restored',validated:true};
  }});
  await assert.rejects(sync.ensure(),/divergente/);
  for(now=30_000;now<3600_000;now+=30_000) await assert.rejects(sync.ensure(true),/divergente/);
  assert.equal(reads,1);
  broken=false;sync.invalidate();await sync.ensure();assert.equal(reads,2);
});

 test('cota esgotada bloqueia novas leituras por seis horas mesmo com recarregar', async()=>{
 let now=0,calls=0;
 const sync=new CaixasFreshness({now:()=>now,probe:async()=>{calls++;throw Object.assign(Error('quota'),{code:'resource-exhausted'});},reload:async()=>{throw Error('não deve carregar');}});
 await assert.rejects(sync.ensure(),/quota/);
 now=3600000;await assert.rejects(sync.ensure(true),/quota/);assert.equal(calls,1);
 now=21600000;await assert.rejects(sync.ensure(),/quota/);assert.equal(calls,2);
 });

test('a recuperação integral já validada na inicialização não é repetida na primeira consulta',async()=>{
 let now=0,revision='1:boot',probes=0;const reloads=[];
 const sync=new CaixasFreshness({now:()=>now,probe:async()=>{probes++;return revision;},reload:async validate=>{reloads.push(validate);return {revision,validated:validate};}});
 sync.seedValidated(revision);
 await sync.ensure();assert.equal(probes,0);assert.deepEqual(reloads,[]);
 now=6000;await sync.ensure();assert.equal(probes,1);assert.deepEqual(reloads,[]);
 now=12000;revision='2:new';await sync.ensure();assert.deepEqual(reloads,[false]);
 now=900000;await sync.ensure();assert.deepEqual(reloads,[false,true]);
});
