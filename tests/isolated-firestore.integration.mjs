import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { getFirestoreDb, listarProdutos, salvarProdutosLote, alterarProdutoFirestore } from '../server/firebase.ts';
import { parseProductBatch } from '../server/productBatch.ts';
import { confirmationIdentity, commitLancamentoConfirmation, updateConfirmedLaunch } from '../server/lancamentoConfirmation.ts';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18082');
const config = JSON.parse(await (await import('node:fs/promises')).readFile('firebase-applet-config.json', 'utf8'));
assert.equal(config.projectId, 'demo-cd-validation');
assert.ok(!config.firestoreDatabaseId);
const cloud = getFirestoreDb();
after(async () => { await cloud.terminate(); const { getRedisClient } = await import('../server/redis.ts'); getRedisClient()?.disconnect(); });
const sample = randomUUID();
test('candidate rules deny client reads and writes while Admin can transact', async () => {
  const root = 'http://127.0.0.1:18082/v1/projects/demo-cd-validation/databases/(default)/documents';
  const path = `produtos/rules-${sample}`;
  await cloud.doc(path).set({codigo: sample});
  assert.equal((await fetch(`${root}/${path}`)).status, 403);
  assert.equal((await fetch(`${root}/${path}`, { method: 'PATCH', headers: {'Content-Type':'application/json'}, body: JSON.stringify({fields:{codigo:{stringValue:'synthetic'}}}) })).status, 403);
  assert.equal((await cloud.doc(path).get()).data().codigo, sample);
  await cloud.doc(path).delete();
});

test('concurrent product retries commit once and deletion leaves an audit record', async () => {
  const batch = parseProductBatch([{codigo: sample, validade:'2026-12-01'}], sample, {id:'fixture', name:'Fixture'});
  const replies = await Promise.all(Array.from({length:5}, () => salvarProdutosLote(batch)));
  assert.equal(replies.filter(result => !result.replayed).length, 1);
  const id = replies[0].products[0].id;
  assert.equal((await listarProdutos()).filter(product => product.id === id).length, 1);
  await alterarProdutoFirestore(id, 'fixture', {status:'validado'});
  await alterarProdutoFirestore(id, 'fixture');
  assert.equal((await cloud.doc(`produtos/${id}`).get()).exists, false);
  const audit = await cloud.collection('produtos_auditoria').where('produtoId', '==', id).get();
  assert.deepEqual(audit.docs.map(row => row.data().action).sort(), ['delete','update']);
  assert.equal((await salvarProdutosLote(batch)).replayed, true);
  assert.equal((await cloud.doc(`produtos/${id}`).get()).exists, false);
});

test('concurrent launch confirmations with different IDs cannot claim the same code', async () => {
  const confirm = (code, seq) => {
    const identity = confirmationIdentity('test', code);
    const row = { id: `fixture-${sample}-${seq}`, caixa:code, pedido:'PED-000', separador_id:`fixture-${seq}` };
    return commitLancamentoConfirmation(identity, [row], {lancamento:row}, async () => []);
  };
  const suffix = String(Date.now());
  const results = await Promise.allSettled([confirm(`CX-00${suffix}`, 1), confirm(suffix, 2)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.statusCode, 409);
  const winner = results.find(result => result.status === 'fulfilled').value.response.lancamento;
  const other = await confirm(suffix + '9', 4);
  await assert.rejects(updateConfirmedLaunch(other.response.lancamento.id, row => ({...row, caixa:suffix})), {statusCode:409});
  await updateConfirmedLaunch(winner.id, row => ({...row, caixa:suffix + '8'}));
  assert.equal((await confirm(suffix, 3)).replayed, false);
});
