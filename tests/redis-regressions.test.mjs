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
    b.onLoad({ filter: /server\/redis\.ts$/ }, async ({path}) => {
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
  const data = new Map(Object.entries(initial)), writes = [];
  globalThis.__redisRegressionClient = {
    get: async key => data.get(key) ?? null,
    hvals: async () => [],
    eval: async (script,n,key,legacy,expected,next) => { if ((data.get(key) ?? '') !== expected) return 0; data.set(key,next); return 1; },
    set: async (...args) => { writes.push(args); data.set(args[0], args[1]); return 'OK'; }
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
  assert.ok(writes.every(args=>args.length===2));
  await redis.saveReiniciosToUpstash(reinicios);
  assert.deepEqual(writes.at(-1).slice(2),['EX',172800]);
});
test('exclusão exige confirmação do Redis e propaga indisponibilidade', async () => {
  fake();
  globalThis.__redisRegressionClient.set = async () => {throw new Error('offline');};
  await assert.rejects(redis.confirmarExclusaoMetricasUpstash([],[],{}), /offline/);
  globalThis.__redisRegressionClient = null;
  await assert.rejects(redis.confirmarExclusaoMetricasUpstash([],[],{}), /indisponível/);
});

