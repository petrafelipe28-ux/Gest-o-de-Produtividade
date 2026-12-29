import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';
const dir = new URL('./.redis-regression-build/', import.meta.url);
await mkdir(dir, { recursive: true });
after(() => rm(dir, { recursive: true, force: true }));
const result = await build({
  entryPoints: ['server/redis.ts'], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false,
  plugins: [{ name: 'mock-connection-only', setup(b) {
    b.onLoad({filter:/server[\\/]firebase\.ts$/},()=>({loader:'js',contents:'export const getFirestoreDb=()=>{throw Error("Unexpected Firebase access")};export const carregarIntervalosExcluidosMigrados=()=>{throw Error("Unexpected migration")};export const salvarIntervalosExcluidosMigrados=()=>{throw Error("Unexpected migration")};export const recuperarReiniciosFirestore=()=>globalThis.__recoverResets(); export const recuperarLancamentosFirestore=()=>{throw Error("Unexpected recovery")};'}));
    b.onLoad({ filter: /server[\\/]redis\.ts$/ }, async ({path}) => {
      const source = await readFile(path, 'utf8');
      const start = source.indexOf('export function getRedisClient()');
      const end = source.indexOf('// Inicializa a conexão', start);
      return { loader: 'ts', contents: source.slice(0, start) +
        'export function getRedisClient(): any { return globalThis.__redisRegressionClient; }\n' + source.slice(end) };
    });
  }}]
});
const file = new URL('redis.mjs', dir);
await writeFile(file, result.outputFiles[0].text);
const redis = await import(file.href);
function fake(initial = {}) {
  const data = new Map(Object.entries({'upstash:reinicios_produtividade':'[]',...initial})), writes = [];
  globalThis.__redisRegressionClient = {
    get: async key => data.get(key) ?? null,
    hgetall: async () => ({}),
    eval: async (script,n,key,legacy,expected,next) => { if ((data.get(key) ?? '') !== expected) return 0; data.set(key,next); return 1; },
    set: async (...args) => { writes.push(args); if(args.includes('NX')&&data.has(args[0]))return null; data.set(args[0], args[1]); return 'OK'; }
  };
  return {data, writes};
}
test('cadastros e cortes carregam mesmo sem chave de caixas', async () => {
  fake({'upstash:separadores': JSON.stringify([{id:'s1', ativo:false}]),
    'upstash:metricas_controle': JSON.stringify({corte_metricas_data:'2026-10-23', exclusoes_metricas_antigas:[{id:'a'}]})});
  const state = await redis.loadDatabaseStateFromUpstash();
  assert.equal(state.separadores[0].ativo, false);
  assert.deepEqual(state.caixas_base, []);
  assert.equal(state.corte_metricas_data, '2026-10-23');
  assert.equal(state.exclusoes_metricas_antigas[0].id, 'a');
});
test('persistência mantém TTL ausente, todos os reinícios e cache anterior válido', async () => {
  const previous = JSON.stringify([{id:'old', caixa:'1'}]);
  const {data, writes} = fake({'upstash:caixas_base':previous});
  const reinicios = Array.from({length:105}, (_,i)=>({id:String(i)}));
  await redis.loadDatabaseStateFromUpstash();
  await redis.saveDatabaseStateToUpstash({caixas_base:[], separadores:[], supervisores:[],
    lancamentos:[], tempos_ociosos:[], reinicios_produtividade:reinicios,
    corte_metricas_data:'2026-10-23', exclusoes_metricas_antigas:[{id:'a'}]});
  assert.equal(data.get('upstash:caixas_base'), previous);
  assert.equal(JSON.parse(data.get('upstash:reinicios_produtividade')).length,105);
  assert.equal(JSON.parse(data.get('upstash:metricas_controle')).corte_metricas_data,'2026-10-23');
  assert.deepEqual(writes.find(args=>args[0]==='upstash:reinicios_produtividade').slice(2),[]);
  assert.equal(writes.find(args=>args[0]==='upstash:metricas_controle').length,2);
  await redis.saveReiniciosToUpstash(reinicios);
  assert.deepEqual(writes.at(-1).slice(2),[]);
});
test('exclusão exige confirmação do Redis e propaga indisponibilidade', async () => {
  fake();
  globalThis.__redisRegressionClient.set = async () => {throw new Error('offline');};
  await assert.rejects(redis.confirmarExclusaoMetricasUpstash([],[],{}), /offline/);
  globalThis.__redisRegressionClient = null;
  await assert.rejects(redis.confirmarExclusaoMetricasUpstash([],[],{}), /indisponível/);
});


test('missing resets recover completely without expiration',async()=>{
 const f=fake();f.data.delete('upstash:reinicios_produtividade');
 globalThis.__recoverResets=async()=>Array.from({length:600},(_,i)=>({id:String(i)}));
 const state=await redis.loadDatabaseStateFromUpstash();assert.equal(state.reinicios_produtividade.length,600);
 assert.deepEqual(f.writes.find(w=>w[0]==='upstash:reinicios_produtividade').slice(2),['NX']);
});
test('reset recovery error preserves cadastros and never caches an empty successful result',async()=>{
 const f=fake({'upstash:separadores':'[{"id":"s"}]'});f.data.delete('upstash:reinicios_produtividade');
 globalThis.__recoverResets=async()=>{throw Error('quota')};
 const state=await redis.loadDatabaseStateFromUpstash();assert.equal(state.reiniciosRecoveryError,'quota');
 assert.equal(state.reinicios_produtividade,undefined);assert.equal(state.separadores[0].id,'s');assert.equal(f.writes.length,0);
});
test('a damaged box journal blocks only the legacy box copy and does not rewrite the journal', async()=>{
 const {writes,data}=fake({'upstash:supervisores':'[{"id":"keep"}]','upstash:lancamentos':'[{"id":"L"}]','upstash:caixas_base':'[{"id":"old","caixa":"123"}]'});
 globalThis.__redisRegressionClient.hgetall=async(key)=>key==='upstash:caixas_base:confirmed_changes:v1'?({123:JSON.stringify({code:"WRONG",at:"2026-10-26T11:00:00Z",item:null})}):{};
 const state=await redis.loadDatabaseStateFromUpstash();
 assert.equal(state.caixasRecoveryRequired,true);
 assert.equal(state.caixas_base,undefined);
 assert.equal(state.supervisores[0].id,'keep');
 assert.equal(data.get('upstash:lancamentos'),'[{"id":"L"}]');
 assert.equal(state.lancamentosRecoveryError!==undefined,true);
 assert.equal(writes.length,0);
});


test('full state never truncates operational intervals at 1,000 records',async()=>{
 const {data}=fake();const tempos=Array.from({length:1501},(_,i)=>({id:'interval-'+i}));
 await redis.saveDatabaseStateToUpstash({caixas_base:[],supervisores:[],separadores:[],tempos_ociosos:[],tempos_operacao:tempos});
 assert.equal(JSON.parse(data.get('upstash:tempos_operacao')).length,1501);
});
