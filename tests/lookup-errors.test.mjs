import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdir, writeFile, rm } from 'node:fs/promises';

const dir = new URL('./.lookup-test-build/', import.meta.url);
await mkdir(dir, { recursive: true });
const originalFetch = globalThis.fetch;
after(async () => { globalThis.fetch = originalFetch; await rm(dir, { recursive: true, force: true }); });
const result = await build({ entryPoints: ['src/utils/apiUtils.ts'], bundle: true, format: 'esm', platform: 'node', write: false });
const file = new URL('api.mjs', dir);
await writeFile(file, result.outputFiles[0].text);
const { safeFetchJson } = await import(file.href);

test('API preserva 404 confirmado para diferenciar caixa ausente de falha', async () => {
  globalThis.fetch = async () => Response.json({ error: 'Caixa não encontrada' }, { status: 404 });
  await assert.rejects(safeFetchJson('/api/caixas_base/537533658'), err => err.status === 404);
});

test('indisponibilidade 503 e falha de rede não são confundidas com 404', async () => {
  globalThis.fetch = async () => Response.json({ error: 'Consulta indisponível' }, { status: 503 });
  await assert.rejects(safeFetchJson('/api/caixas_base/537533658'), err => err.status === 503);
  globalThis.fetch = async () => { throw Error('offline'); };
  await assert.rejects(safeFetchJson('/api/caixas_base/537533658'), err => err.status !== 404 && /conexão/.test(err.message));
});

test('aviso de cota aparece em português e preserva o status HTTP',async()=>{
 globalThis.fetch=async()=>Response.json({error:'Quota limit exceeded. Cause - Free daily read units per project'},{status:503});
 await assert.rejects(safeFetchJson('/api/caixas_base'),error=>error.status===503 && /limite de leituras do Firebase/.test(error.message) && !/Quota/.test(error.message));
});
