import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdir, writeFile, rm } from 'node:fs/promises';

const tempDir = new URL('./.firestore-test-build/', import.meta.url);
await mkdir(tempDir, { recursive: true });
after(() => rm(tempDir, { recursive: true, force: true }));
const result = await build({
  entryPoints: ['server/firebase.ts'], bundle: true, platform: 'node', format: 'esm',
  write: false, plugins: [{ name: 'sdk-mock', setup(b) {
    b.onResolve({ filter: /^firebase\// }, ({ path }) => ({ path, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ loader: 'js', contents:
      path === 'firebase/app'
        ? 'export const getApps=()=>[]; export const initializeApp=()=>({}); export const getApp=()=>({});'
        : `export const getFirestore=()=>({});
           export const collection=(_, name)=>name;
           export const documentId=()=> '__name__';
           export const orderBy=(field)=>({order:field});
           export const limit=(count)=>({count});
           export const startAfter=(cursor)=>({cursor});
           export const query=(name,...constraints)=>({name,constraints});
           export const getDocs=(query)=>globalThis.__readCaixas(query);
           export const doc=()=>{}; export const getDoc=()=>{}; export const setDoc=()=>{};
           export const deleteDoc=()=>{}; export const writeBatch=()=>{};
           export const where=()=>{}; export const getCountFromServer=()=>{};`
    }));
  }}]
});
const compiled = new URL('firebase.mjs', tempDir);
await writeFile(compiled, result.outputFiles[0].text);
const { carregarTodasCaixasFirestore } = await import(compiled.href);

test('recuperação percorre todas as páginas e mantém o ID oficial do documento', async () => {
  const docs = Array.from({length: 1001}, (_, i) => ({
    id: `cx_${String(i).padStart(5, '0')}`,
    data: () => ({ id: 'id-antigo', caixa: String(i), pedido: i === 1000 ? '537533658' : String(i), itens: 7 })
  }));
  let calls = 0;
  globalThis.__readCaixas = async q => {
    calls++;
    assert.equal(q.name, 'caixas_base');
    assert.equal(q.constraints.find(c => c.order)?.order, '__name__');
    const count = q.constraints.find(c => c.count).count;
    assert.equal(count, 500);
    const cursor = q.constraints.find(c => c.cursor)?.cursor;
    const start = cursor ? docs.indexOf(cursor) + 1 : 0;
    const page = docs.slice(start, start + count);
    return { docs: page, size: page.length };
  };
  const boxes = await carregarTodasCaixasFirestore();
  assert.equal(calls, 3);
  assert.equal(boxes.length, 1001);
  assert.equal(new Set(boxes.map(b => b.id)).size, 1001);
  assert.equal(boxes.at(-1).pedido, '537533658');
  assert.equal(boxes.at(-1).id, docs.at(-1).id);
});

test('falha do Firestore rejeita a recuperação em vez de retornar coleção vazia', async () => {
  globalThis.__readCaixas = async () => { throw Error('permission-denied'); };
  await assert.rejects(carregarTodasCaixasFirestore(), /permission-denied/);
});

test('coleção realmente vazia retorna vazio', async () => {
  globalThis.__readCaixas = async () => ({ docs: [], size: 0 });
  assert.deepEqual(await carregarTodasCaixasFirestore(), []);
});
