import { createHash, randomUUID } from 'node:crypto';
import { doc, getDocFromServer, runTransaction } from './firestoreAdminAdapter';
import { getFirestoreDb } from './firebase';
import type { Lancamento, TempoOperacao } from '../src/types';

export function confirmationIdentity(kind: string, input: unknown, suppliedId?: string) {
  const id = suppliedId ?? randomUUID();
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(id)) {
    throw Object.assign(new Error('Identificador de confirmação inválido.'), { statusCode: 400 });
  }
  return { id, fingerprint: createHash('sha256').update(JSON.stringify({ kind, input })).digest('hex') };
}

function requireDb() {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase indisponível. A confirmação não foi salva; tente novamente.');
  return db;
}

function readReceipt(snapshot: any, fingerprint: string) {
  if (!snapshot.exists()) return null;
  const receipt = snapshot.data();
  if (receipt.fingerprint !== fingerprint) {
    throw Object.assign(new Error('Esta confirmação já foi usada para outro conteúdo.'), { statusCode: 409 });
  }
  return receipt;
}

export async function getLancamentoConfirmation(identity: { id: string; fingerprint: string }) {
  const snapshot = await getDocFromServer(doc(requireDb(), 'config', `confirmacao_lancamento_${identity.id}`));
  const receipt = readReceipt(snapshot, identity.fingerprint);
  if (!receipt) return null;
  // A retry must not resurrect launches or intervals explicitly deleted later.
  const rows: Lancamento[] = receipt.response.lancamentos || [receipt.response.lancamento].filter(Boolean);
  const existingRows: Lancamento[] = [];
  for (const row of rows) {
    const current = await getDocFromServer(doc(requireDb(), 'lancamentos', row.id));
    if (!current.exists()) throw Object.assign(new Error('Esta confirmação já foi processada, mas um lançamento foi removido depois. Atualize a tela.'), { statusCode: 409 });
    existingRows.push(current.data() as Lancamento);
  }
  if (receipt.response.lancamentos) receipt.response.lancamentos = existingRows;
  else if (existingRows[0]) receipt.response.lancamento = existingRows[0];
  const tempos: TempoOperacao[] = [];
  for (const tempo of receipt.tempos || []) {
    const current = await getDocFromServer(doc(requireDb(), 'tempos_operacao', tempo.id));
    if (current.exists()) tempos.push(current.data() as TempoOperacao);
  }
  return { ...receipt, tempos };
}

// Same normalization used by the operational duplicate checks; placeholders
// match only themselves and must not collide with ordinary numeric codes.
export function launchAliasKeys(row: Pick<Lancamento, 'caixa' | 'pedido'>): string[] {
  const keys = new Set<string>();
  for (const code of [row.caixa, row.pedido]) {
    const value = code?.replace(/[\x00-\x1F\x7F]/g, '').trim().toUpperCase();
    if (!value || value === 'PED-000' || value === 'PED-') continue;
    keys.add(`exact:${value}`);
    const stripped = value.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i, '');
    if (stripped) keys.add(`stripped:${stripped}`);
    const digits = stripped.replace(/\D/g, '');
    if (digits) keys.add(`digits:${digits.replace(/^0+/, '')}`);
  }
  return [...keys];
}

const aliasDoc = (db: any, alias: string) => doc(db, 'lancamentos_confirmacao_indices', createHash('sha256').update(alias).digest('hex'));

async function readLaunchReservations(db: any, transaction: any, aliases: Map<string, string>) {
  // Read every reservation and its owner before writing. Stale references to
  // deleted or recoded rows can be replaced without resurrecting those rows.
  const reservations = [...aliases].map(([alias, owner]) => ({ alias, owner, ref: aliasDoc(db, alias) }));
  const claims = await Promise.all(reservations.map(item => transaction.get(item.ref)));
  const ownerIds = [...new Set(claims.filter(claim => claim.exists()).map(claim => claim.data().owner as string))];
  const owners = new Map(await Promise.all(ownerIds.map(async id => [id, await transaction.get(doc(db, 'lancamentos', id))] as const)));
  for (let i = 0; i < reservations.length; i++) {
    const claim = claims[i];
    const owner = claim.exists() ? owners.get(claim.data().owner) : undefined;
    if (claim.exists() && claim.data().owner !== reservations[i].owner && owner?.exists() && launchAliasKeys(owner.data()).includes(reservations[i].alias)) {
      throw Object.assign(new Error('A caixa ou o pedido já foi confirmado. Atualize a lista antes de reenviar.'), { statusCode: 409 });
    }
  }
  return reservations;
}

export async function updateConfirmedLaunch(id: string, edit: (row: Lancamento) => Lancamento) {
  const db = requireDb();
  const ref = doc(db, 'lancamentos', id);
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) return null;
    const updated = edit(snapshot.data() as Lancamento);
    const aliases = new Map(launchAliasKeys(updated).map(alias => [alias, id]));
    const reservations = await readLaunchReservations(db, transaction, aliases);
    transaction.set(ref, JSON.parse(JSON.stringify(updated)));
    for (const { ref: index, owner } of reservations) transaction.set(index, { owner });
    return updated;
  });
}

// A receipt and all business records commit together. A lost HTTP response can
// be retried using the same ID, even after a server restart, without another write.
export async function commitLancamentoConfirmation<T>(
  identity: { id: string; fingerprint: string },
  lancamentos: Lancamento[],
  response: T,
  buildTempos: (previous: Map<string, TempoOperacao>) => Promise<TempoOperacao[]>
): Promise<{ response: T; tempos: TempoOperacao[]; replayed: boolean }> {
  const db = requireDb();
  const operadores = [...new Set(lancamentos.map(l => l.separador_id))];
  const aliases = new Map<string, string>();
  for (const row of lancamentos) {
    for (const alias of launchAliasKeys(row)) {
      if (aliases.has(alias)) throw Object.assign(new Error('O lote contém lançamentos repetidos.'), { statusCode: 409 });
      aliases.set(alias, row.id);
    }
  }
  if (lancamentos.length + aliases.size + operadores.length * 2 + 1 > 500) {
    throw Object.assign(new Error('Lote muito grande para confirmação única. Divida em lotes menores.'), { statusCode: 400 });
  }
  const receiptRef = doc(db, 'config', `confirmacao_lancamento_${identity.id}`);
  return runTransaction(db, async transaction => {
    const existing = readReceipt(await transaction.get(receiptRef), identity.fingerprint);
    if (existing) return { response: existing.response, tempos: existing.tempos, replayed: true };
    const reservations = await readLaunchReservations(db, transaction, aliases);
    const previous = new Map<string, TempoOperacao>();
    const cursors = operadores.map(id => doc(db, 'config', `ultimo_lote_${createHash('sha256').update(id).digest('hex')}`));
    for (let i = 0; i < operadores.length; i++) {
      const snapshot = await transaction.get(cursors[i]);
      if (snapshot.exists()) previous.set(operadores[i], snapshot.data().tempo);
    }
    const tempos = await buildTempos(previous);
    const receipt = JSON.parse(JSON.stringify({ fingerprint: identity.fingerprint, response, tempos }));
    if (Buffer.byteLength(JSON.stringify(receipt)) > 750_000) {
      throw Object.assign(new Error('Conteúdo do lote muito grande. Divida em lotes menores.'), { statusCode: 400 });
    }
    for (const item of lancamentos) {
      transaction.set(doc(db, 'lancamentos', item.id), JSON.parse(JSON.stringify(item)));
    }
    for (const tempo of tempos) {
      transaction.set(doc(db, 'tempos_operacao', tempo.id), JSON.parse(JSON.stringify(tempo)));
      const index = operadores.indexOf(tempo.operadorId);
      transaction.set(cursors[index], { tempo });
    }
    for (const { ref, owner } of reservations) transaction.set(ref, { owner });
    transaction.set(receiptRef, receipt);
    return { response, tempos, replayed: false };
  });
}
