import {recordDbUsage} from './dbUsage';
import {resourceBudget} from './resourceBudgetManager';
import {firebasePrimaryTarget,acceptMigrationCertificate,currentMigrationCertificate} from './migrationAuthority';
import {recoverCompactCaixas} from './compactCaixasRecovery';
import {recoverLaunchSnapshot,recoverBoxesSnapshot,applyLaunchChanges} from './launchSnapshotRecovery';
import {prepareLaunchJournal,applyLaunchJournal} from './firestoreLaunchJournal';
import {readHybridMutationRevision,applyHybridMutationRevision} from './hybridMutationRevision';
import {recoverFirestorePages} from './firestoreRecoveryPages';
import { createFirestoreIdentityLease } from './firestoreIdentityLease';
import { FirebaseIdentityStepError, runFirebaseIdentityStep, type IdentityLog } from './firestoreIdentityDiagnostics';
import { initializeApp } from 'firebase/app';
import { firestoreBackendConfig, selectFirestoreProject, MissingFirestoreBackendApiKey } from './firestoreBackendConfig';
import { getAuth, connectAuthEmulator, inMemoryPersistence, setPersistence, signInWithEmailAndPassword } from 'firebase/auth';
import { 
  getFirestore,
  connectFirestoreEmulator, 
  collection, 
  getDocs,
  getDocsFromServer, 
  doc, 
  getDoc,
  getDocFromServer,
  setDoc, 
  deleteDoc, 
  writeBatch, 
  query, 
  orderBy, 
  limit, 
  startAfter, 
  where,
  documentId,
  runTransaction,
  getCountFromServer 
} from './firestoreBudget';
import { randomUUID,createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { loadDurableCaixasFromUpstash, saveDurableCaixasToUpstash, patchDurableCaixasInUpstash } from './redis';
import fs from 'fs';
import path from 'path';

let dbFirestore: any = null;
let isFirebaseInitialized = false;

export function getFirestoreDb() {
  if(process.env.REDIS_PRIMARY_TEMPORARY==='true')return null;
  if (dbFirestore) return dbFirestore;

  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      console.log('Firebase config not found, using local storage.');
      return null;
    }

    const rawConfig = fs.readFileSync(configPath, 'utf-8');
    const config = selectFirestoreProject(JSON.parse(rawConfig),process.env);

    const emulator = process.env.FIRESTORE_EMULATOR_HOST;
    if (emulator && (config.projectId !== 'demo-cd-validation' || emulator !== '127.0.0.1:18082')) {
      throw new Error('O modo de teste exige o projeto sintético e emulador local.');
    }
    const app = initializeApp(firestoreBackendConfig(config, process.env), 'cd-logistica-backend');
    dbFirestore = getFirestore(app, config.firestoreDatabaseId || undefined);
    if (emulator) connectFirestoreEmulator(dbFirestore, '127.0.0.1', 18082);
    isFirebaseInitialized = true;
    console.log('Cliente Firestore configurado; acesso ao banco ainda não verificado.');
    return dbFirestore;
  } catch (error) {
    if (error instanceof MissingFirestoreBackendApiKey) throw error;
    console.error('Não foi possível carregar o cliente Firestore.');
    return null;
  }
}

// The Render process is the only Firebase Auth user allowed by the candidate
// rules. Application accounts keep their existing password and Redis session.
let identity: ReturnType<typeof createFirestoreIdentityLease> | undefined;
export function isFirestoreIdentityReady() { return identity?.ready() ?? false; }
let quotaContingency = false;
let startupCaixasRevision: string | undefined;
export function getStartupCaixasRevision() { return startupCaixasRevision; }
export function isFirestoreQuotaContingency() { return process.env.REDIS_PRIMARY_TEMPORARY==='true' || quotaContingency; }
/** Only a successful server read under the authenticated identity ends the
 * quota incident. No reauthentication loops and no collection scan. */
export async function probeFirestoreQuotaRecovery():Promise<boolean>{
 if(process.env.REDIS_PRIMARY_TEMPORARY==='true')return false;
 if(!quotaContingency)return true;
 if(!isFirestoreIdentityReady())return false;
 try{
  const revision=await getCaixasRevision();
  if(typeof revision!=='string'||!revision)return false;
  startupCaixasRevision=revision;
  quotaContingency=false;
  console.info('[Contingência] Leitura de revisão Firebase restabelecida.');
  return true;
 }catch{return false;}
}
export function activateFirestoreQuotaContingency(error:unknown) {
  if(firebasePrimaryTarget())return false;
  if(process.env.LANCAMENTOS_CONTINGENCIA!=='true' || process.env.FIRESTORE_QUOTA_CACHE_BOOT!=='true' ||
     process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST ||
     !isFirestoreIdentityReady() || (error as {code?:string})?.code!=='resource-exhausted')return false;
  quotaContingency=true;
  return true;
}

export async function initializeFirestoreIdentity(log?: IdentityLog) {
  const email = process.env.FIRESTORE_BACKEND_EMAIL;
  const password = process.env.FIRESTORE_BACKEND_PASSWORD;
  const uid = process.env.FIRESTORE_BACKEND_UID;
  const expectedProject = process.env.FIRESTORE_BACKEND_PROJECT_ID;
  const expectedDatabase = process.env.FIRESTORE_BACKEND_DATABASE_ID;
  if (!email || !password || !uid || !expectedProject || !expectedDatabase) {
    throw new Error('Identidade Firebase do servidor não configurada.');
  }
  const config = getFirebaseConfigDetails();
  if (config?.projectId !== expectedProject || config?.firestoreDatabaseId !== expectedDatabase) {
    throw new Error('Projeto ou banco Firebase divergente.');
  }
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator || process.env.FIRESTORE_EMULATOR_HOST) {
    if (emulator !== '127.0.0.1:19099' || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18082' ||
        expectedProject !== 'demo-cd-validation') throw new Error('Emuladores inconsistentes.');
  } else if (process.env.FIRESTORE_BACKEND_ALLOW_CLOUD !== 'true') {
    throw new Error('Conexão de nuvem não habilitada.');
  }
  const db = await runFirebaseIdentityStep('firestore_client', () => {
    const client = getFirestoreDb();
    if (!client) throw new Error('Firestore indisponível.');
    return client;
  }, log);
  const auth = await runFirebaseIdentityStep('auth_instance', () => getAuth(db.app), log);
  if (emulator) await runFirebaseIdentityStep('auth_emulator', () => {
    connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
  }, log);
  await runFirebaseIdentityStep('auth_persistence', () => setPersistence(auth, inMemoryPersistence), log);
  identity = createFirestoreIdentityLease({
    uid,
    currentUser: () => auth.currentUser,
    signIn: async () => (await signInWithEmailAndPassword(auth, email, password)).user,
    probe: async () => {
      try {
        const revision = await getDocFromServer(doc(db, 'config', 'caixas_base_revision'));
        startupCaixasRevision = revision.exists() ? revision.data().revision : 'initial-v2';
        if (typeof startupCaixasRevision !== 'string' || !startupCaixasRevision) throw new Error('Revisão da Base Geral inválida.');
        return revision;
      }
      catch (error) {
        // Only explicit quota exhaustion, after successful project, UID and token checks.
        if (process.env.LANCAMENTOS_CONTINGENCIA === 'true' &&
            process.env.FIRESTORE_QUOTA_CACHE_BOOT === 'true' &&
            !emulator && (error as {code?:string})?.code === 'resource-exhausted') {
          quotaContingency = true;
          console.warn('[Contingência] Firestore sem cota: identidade autenticada; revisão não verificada.');
          return;
        }
        throw error;
      }
    },
    logStartup: log,
    onFailure: error => {
      const detail = error instanceof FirebaseIdentityStepError ? { step: error.step, reason: error.reason } : {};
      console.warn(JSON.stringify({ event: 'firebase_identity_retry', ...detail }));
    },
  });
  await identity.start();
}

export interface SyncOptions {
  skipCaixasBaseIfHasLocal?: boolean;
  maxLancamentos?: number;
  recoverAllLancamentos?: boolean;
  skipLancamentos?: boolean;
  skipReinicios?: boolean;
}

/**
 * Realiza contagem nativa de documentos usando a agregação do Firestore (Count Aggregation).
 * A agregação evita baixar documentos individuais; a cobrança depende das entradas de índice lidas.
 */
export async function getFirestoreCollectionCount(collectionName: string): Promise<number> {
  const db = getFirestoreDb();
  if (!db) return 0;

  try {
    const colRef = collection(db, collectionName);
    const countSnap = await getCountFromServer(colRef);
    return countSnap.data().count;
  } catch (err) {
    console.error(`🔥 [Firestore Count] Erro ao obter contagem de [${collectionName}]:`, err);
    return 0;
  }
}

/** Count only: a failed aggregation is unavailable, not an empty collection. */
async function fetchFirestoreAggregateStats() {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível para contagem.');
  const collections = {
    totalCaixas: 'caixas_base', totalLancamentos: 'lancamentos', totalSeparadores: 'separadores',
    totalSupervisores: 'supervisores', totalTemposOciosos: 'tempos_ociosos', totalProdutos: 'produtos'
  } as const;
  const entries = await Promise.all(Object.entries(collections).map(async ([key, name]) => {
    const snapshot = await getCountFromServer(collection(db, name));
    return [key, snapshot.data().count] as const;
  }));
  return Object.fromEntries(entries);
}

// Aggregate counts are diagnostics, not the operational data source. Share one
// request across supervisors and stop retrying on quota exhaustion.
let aggregateStatsCache: Awaited<ReturnType<typeof fetchFirestoreAggregateStats>> | undefined;
let aggregateStatsFlight: Promise<Awaited<ReturnType<typeof fetchFirestoreAggregateStats>>> | undefined;
let aggregateStatsUntil = 0;
export async function getFirestoreAggregateStats() {
  if (aggregateStatsFlight) return aggregateStatsFlight;
  if (Date.now() < aggregateStatsUntil) {
    if (aggregateStatsCache) return aggregateStatsCache;
    throw new Error('Contagens temporariamente indisponíveis.');
  }
  aggregateStatsFlight = fetchFirestoreAggregateStats().then(value => {
    aggregateStatsCache = value;
    aggregateStatsUntil = Date.now() + 15 * 60_000;
    return value;
  }).catch(error => {
    aggregateStatsCache = undefined;
    aggregateStatsUntil = Date.now() + ((error as {code?:string})?.code === 'resource-exhausted' ? 60 * 60_000 : 60_000);
    throw error;
  }).finally(() => { aggregateStatsFlight = undefined; });
  return aggregateStatsFlight;
}

/**
 * Blindagem do Cache no Boot (Eliminar Picos de Leituras):
 * Adiciona uma trava no carregamento inicial: verifica com .limit(1) se o Firestore
 * já possui dados em caixas_base ou separadores.
 * Se já contiver dados, QUALQUER script de seed (reset da base original) ou sobrescrita
 * é ESTRITAMENTE BLOQUEADO, respeitando 100% as planilhas importadas anteriormente.
 */
export async function verificarSeFirestoreTemDados(): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db) return false;

  try {
    const colRef = collection(db, 'caixas_base');
    const q = query(colRef, limit(1));
    const snap = await getDocs(q);

    if (!snap.empty && snap.docs.length > 0) {
      console.log("🔒 [Blindagem Boot] Firestore já possui caixas_base cadastradas. Seed e sobrescrita BLOQUEADOS.");
      return true;
    }

    const sepRef = collection(db, 'separadores');
    const sepSnap = await getDocs(query(sepRef, limit(1)));
    if (!sepSnap.empty && sepSnap.docs.length > 0) {
      console.log("🔒 [Blindagem Boot] Firestore já possui separadores cadastrados. Seed e sobrescrita BLOQUEADOS.");
      return true;
    }

    return false;
  } catch (err) {
    console.error('Erro ao verificar registros no Firestore:', err);
    // Em caso de erro na checagem, por segurança NUNCA autoriza seed
    return true;
  }
}

export async function verificarECarregarDadosIniciais(): Promise<boolean> {
  const temDados = await verificarSeFirestoreTemDados();
  if (temDados) {
    console.log("🔒 [Blindagem Boot] Banco de dados já contém registros. Carga inicial ignorada.");
    return false;
  }
  console.log("⚡ [Startup Firestore] Banco de dados 100% vazio. Carga inicial autorizada.");
  return true;
}

/**
 * Salva snapshot compacto das caixas em documentos particionados (1.500 itens por doc).
 * Isso permite que um Cold Start no Render recupere todas as ~20.000 caixas em apenas ~14 leituras,
 * em vez de disparar 20.000 leituras individuais no Firestore.
 */
export async function saveCaixasSnapshotToFirestore(caixas: any[]): Promise<void> {
  const db = getFirestoreDb();
  if (!db || !Array.isArray(caixas) || caixas.length === 0) return;

  try {
    const CHUNK_SIZE = 1500;
    const totalParts = Math.ceil(caixas.length / CHUNK_SIZE);
    const nowIso = new Date().toISOString();
    
    for (let i = 0; i < totalParts; i++) {
      const chunk = caixas.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const partDocRef = doc(db, '_cache_snapshots', `part_${i}`);
      await setDoc(partDocRef, {
        partIndex: i,
        count: chunk.length,
        items: chunk,
        updatedAt: nowIso
      });
    }

    const metaRef = doc(db, '_cache_snapshots', '_manifest');
    await setDoc(metaRef, {
      totalItems: caixas.length,
      totalParts,
      chunkSize: CHUNK_SIZE,
      updatedAt: nowIso
    });

    // Quando geramos um novo snapshot compacto completo, limpamos a lista de exclusões pendentes
    // pois o novo snapshot já reflete com fidelidade 100% o estado atual
    try {
      const delDocRef = doc(db, '_cache_snapshots', 'deleted_caixas');
      await setDoc(delDocRef, { ids: [], updatedAt: nowIso });
    } catch {
      // non-blocking
    }

    console.log(`⚡ [Firestore Snapshot] Snapshot salvo com sucesso: ${caixas.length} caixas divididas em ${totalParts} partes.`);
  } catch (err) {
    console.warn('Notice: Could not save caixas snapshot to Firestore:', err);
  }
}

/**
 * Marca uma caixa na lista permanente de exclusões no Firestore para que
 * nenhum snapshot anterior a ressuscite após um restart ou recarregamento.
 */
export async function markCaixaDeletedInFirestore(id: string, caixaCode?: string): Promise<void> {
  if(firebasePrimaryTarget())return; // The atomic canonical change journal already preserves the deletion/reinsertion.

  const db = getFirestoreDb();
  if (!db) return;
  try {
    const delDocRef = doc(db, '_cache_snapshots', 'deleted_caixas');
    const snap = await getDoc(delDocRef);
    let ids: string[] = [];
    if (snap.exists()) {
      const data = snap.data();
      ids = Array.isArray(data?.ids) ? [...data.ids] : [];
    }
    const cleanId = (id || '').trim();
    const cleanCode = (caixaCode || '').trim().toUpperCase();
    if (cleanId && !ids.includes(cleanId)) ids.push(cleanId);
    if (cleanCode && !ids.includes(cleanCode)) ids.push(cleanCode);
    await setDoc(delDocRef, { ids, updatedAt: new Date().toISOString() });
    console.log(`🔥 [Firestore] Caixa ${cleanCode || cleanId} marcada na lista de exclusão permanente.`);
  } catch (err) {
    console.warn('Notice marking caixa as deleted:', err);
  }
}

/**
 * Remove uma caixa da lista de exclusões se ela for recriada / adicionada novamente.
 */
export async function unmarkCaixaDeletedInFirestore(id: string, caixaCode?: string): Promise<void> {
  if(firebasePrimaryTarget())return; // The atomic canonical change journal already preserves the deletion/reinsertion.

  const db = getFirestoreDb();
  if (!db) return;
  try {
    const delDocRef = doc(db, '_cache_snapshots', 'deleted_caixas');
    const snap = await getDoc(delDocRef);
    if (!snap.exists()) return;
    const data = snap.data();
    let ids: string[] = Array.isArray(data?.ids) ? [...data.ids] : [];
    const cleanId = (id || '').trim();
    const cleanCode = (caixaCode || '').trim().toUpperCase();
    const prevLen = ids.length;
    ids = ids.filter(i => i !== cleanId && i !== cleanCode);
    if (ids.length !== prevLen) {
      await setDoc(delDocRef, { ids, updatedAt: new Date().toISOString() });
    }
  } catch (err) {
    console.warn('Notice unmarking caixa as deleted:', err);
  }
}

/**
 * Carrega o snapshot particionado das caixas do Firestore junto com o timestamp do manifesto.
 */
export async function loadCaixasSnapshotFromFirestore(): Promise<{ items: any[]; updatedAt?: string; sourceCount?: number; totalItems?: number } | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const metaRef = doc(db, '_cache_snapshots', '_manifest');
    const metaSnap = await getDoc(metaRef);
    if (!metaSnap.exists()) {
      return null;
    }

    const meta = metaSnap.data();
    const totalParts = meta?.totalParts || 0;
    if (totalParts <= 0) return null;

    const allCaixas: any[] = [];
    for (let i = 0; i < totalParts; i++) {
      const partRef = doc(db, '_cache_snapshots', `part_${i}`);
      const partSnap = await getDoc(partRef);
      if (!partSnap.exists()) throw new Error('Parte ausente no snapshot compacto.');
      if (partSnap.exists()) {
        const pData = partSnap.data();
        if (Array.isArray(pData?.items)) {
          allCaixas.push(...pData.items);
        }
      }
    }

    if (allCaixas.length !== meta.totalItems) throw new Error('Contagem inválida no snapshot compacto.');
    if (allCaixas.length > 0) {
      console.log(`⚡ [Blindagem Boot] Recuperadas ${allCaixas.length} caixas do Firestore em apenas ${totalParts + 1} leituras!`);
      return { items: allCaixas, updatedAt: meta?.updatedAt, sourceCount: meta?.sourceCount, totalItems: meta?.totalItems };
    }
    return null;
  } catch (err) {
    console.warn('Notice: Could not load snapshot from Firestore:', err);
    return null;
  }
}

/**
 * Carrega caixas novas ou atualizadas no Firestore após uma data de referência (Delta Sync).
 * Blindado: desativado para garantir zero leituras em caixas_base no Firestore.
 */
export async function carregarNovasCaixasFirestore(afterDate: string): Promise<any[]> {
  // Blindado: as caixas são gerenciadas na nuvem via Upstash Redis
  return [];
}

const CAIXAS_INITIAL_REVISION = 'initial-v2';

export async function getCaixasRevision(): Promise<string> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível para validar a Base Geral.');
  const snapshot = await getDocFromServer(doc(db, 'config', 'caixas_base_revision'));
  recordDbUsage('Firebase / revisão da Base Geral',{reads:1});
  return snapshot.exists() ? snapshot.data().revision : CAIXAS_INITIAL_REVISION;
}

let operationalRevision:{value:string;until:number}|undefined;
let revisionFlight:Promise<string>|undefined;
export function getOperationalCaixasRevision(){
 if(operationalRevision&&Date.now()<operationalRevision.until)return Promise.resolve(operationalRevision.value);
 if(revisionFlight)return revisionFlight;
 revisionFlight=getCaixasRevision().then(value=>{operationalRevision={value,until:Date.now()+30000};return value;}).finally(()=>{revisionFlight=undefined;});return revisionFlight;
}
let caixasRecovery: Promise<import('./caixasUpstashCache').CaixasSnapshot> | null = null;
let caixasRecoveryBlockedUntil = 0;
let caixasRecoveryError: any = null;

/** Upstash sem TTL; apenas mudanças ausentes são recuperadas no Firebase. */
export async function carregarTodasCaixasFirestore(): Promise<any[]> {
  return (await carregarSnapshotCaixas()).items;
}

export async function carregarSnapshotCaixas(): Promise<import('./caixasUpstashCache').CaixasSnapshot> {
  if(firebasePrimaryTarget())return recoverMigratedCaixas();
  if (caixasRecovery) return caixasRecovery;
  // Protege também boot e sincronização manual, que não passam por CaixasFreshness.
  if (Date.now() < caixasRecoveryBlockedUntil) throw caixasRecoveryError;
  caixasRecovery = (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const cached = await loadDurableCaixasFromUpstash();
      const before = await getCaixasRevision();
      if (cached?.revision === before && cached.complete !== false) return cached;
      const items = cached && cached.complete !== false
        ? await recuperarMudancasCaixas(cached.items, cached.revision, before)
        : await migrarSnapshotLegadoCaixas();
      const after = await getCaixasRevision();
      if (before !== after) continue; // Houve gravação durante a paginação: nunca publica mistura.
      const persisted = await saveDurableCaixasToUpstash({ revision: after, items }, cached?.revision || null);
      if (!persisted) console.warn('Base recuperada do Firebase; Upstash não confirmou persistência.');
      return { revision: after, items };
    }
    throw new Error('Base em atualização. Tente recarregar novamente em instantes.');
  })();
  try {
    const snapshot = await caixasRecovery;
    caixasRecoveryError = null;
    caixasRecoveryBlockedUntil = 0;
    return snapshot;
  } catch (error: any) {
    caixasRecoveryError = error;
    const code = String(error?.code || '');
    const quota = code.includes('resource-exhausted');
    const incomplete = code === 'CAIXAS_SNAPSHOT_MISMATCH' || code === 'CAIXAS_RECOVERY_REQUIRED';
    caixasRecoveryBlockedUntil = Date.now() + (quota ? 6 * 60 * 60_000 : incomplete ? 60 * 60_000 : 60_000);
    throw error;
  } finally { caixasRecovery = null; }
}

function revisionSequence(revision: string): number {
  if (revision === CAIXAS_INITIAL_REVISION) return 0;
  const sequence = Number(revision.split(':')[0]);
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Versão da base inválida.');
  return sequence;
}

/** Diário transacional: recupera somente lotes que não chegaram ao Upstash. */
async function recuperarMudancasCaixas(items: any[], cachedRevision: string, targetRevision: string): Promise<any[]> {
  const start = revisionSequence(cachedRevision);
  const end = revisionSequence(targetRevision);
  if (end <= start || end - start > 500) throw new Error('Recuperação limitada a 500 lotes de alterações. Restaure uma exportação atualizada no Upstash.');
  const changes = await getDocs(query(collection(getFirestoreDb(), 'caixas_base_changes'),
    where('sequence', '>', start), where('sequence', '<=', end), orderBy('sequence'), limit(501)));
  recordDbUsage('Firebase / diário de alterações da Base Geral',{reads:Math.max(1,changes.size)});
  const relevant = changes.docs.map(item => item.data()).filter(item => item.sequence <= end);
  if (relevant.length !== end - start || relevant.some((item, index) => item.sequence !== start + index + 1)
      || relevant.at(-1)?.revision !== targetRevision) {
    throw new Error('Histórico de alterações incompleto. Nenhuma leitura completa foi realizada.');
  }
  const map = new Map(items.map(item => [item.id, item]));
  for (const change of relevant) {
    for (const item of change.items) map.set(item.id, { ...map.get(item.id), ...item });
    for (const id of change.deletedIds) map.delete(id);
  }
  return Array.from(map.values());
}

/** Migração econômica: usa o snapshot compacto existente, nunca varre a coleção. */
export async function migrarSnapshotLegadoCaixas(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível.');
  const snapshot = await loadCaixasSnapshotFromFirestore();
  if (!snapshot || !snapshot.updatedAt || !Number.isFinite(Date.parse(snapshot.updatedAt))) {
    throw Object.assign(new Error('Não há uma cópia compacta válida para recuperar a base sem leitura completa. Restaure a base no Upstash por uma exportação; nenhuma varredura automática foi realizada.'), { code: 'CAIXAS_RECOVERY_REQUIRED' });
  }
  // updatedAt é ISO UTC nas gravações do sistema. A sobreposição inclui o instante do snapshot.
  const changed = await getDocs(query(collection(db, 'caixas_base'),
    where('updatedAt', '>=', snapshot.updatedAt), orderBy('updatedAt'), limit(501)));
  if (changed.size > 500) {
    throw Object.assign(new Error('Há mais de 500 alterações pendentes. A recuperação foi limitada para proteger as leituras; restaure uma exportação atualizada no Upstash.'), { code: 'CAIXAS_RECOVERY_REQUIRED' });
  }
  const deleted = await getDoc(doc(db, '_cache_snapshots', 'deleted_caixas'));
  const deletedIds = new Set<string>(deleted.exists() ? deleted.data().ids || [] : []);
  const map = new Map<string, any>();
  for (const item of snapshot.items) {
    if (item.id && item.caixa && !deletedIds.has(item.id) && !deletedIds.has(item.caixa.trim().toUpperCase())) map.set(item.id, item);
  }
  // Documentos encontrados na coleção oficial prevalecem, inclusive caixas recriadas.
  for (const item of changed.docs) map.set(item.id, { ...item.data(), id: item.id });
  const count = (await getCountFromServer(collection(db, 'caixas_base'))).data().count;
  // A coleção original caixas_base possui registros duplicados históricos (2.703 duplicatas de importações anteriores).
  // Deduplicados no snapshot compacto, a contagem líquida preserva as caixas únicas oficiais.
  const expectedDuplicates = (snapshot.sourceCount && snapshot.totalItems)
    ? (snapshot.sourceCount - snapshot.totalItems)
    : (count > map.size && count - map.size === 2703 ? 2703 : 0);
  const effectiveCount = count - expectedDuplicates;
  // Cópias antigas podem ter sido publicadas depois dos registros que não incluíram.
  // Confere até 200 registros recentes, dentro do orçamento total de 500 documentos.
  const remainingBudget = Math.min(200, 500 - changed.size);
  if (effectiveCount > map.size && effectiveCount - map.size <= remainingBudget) {
    const recent = await getDocs(query(collection(db, 'caixas_base'), orderBy('updatedAt', 'desc'), limit(remainingBudget)));
    for (const item of recent.docs) map.set(item.id, { ...item.data(), id: item.id });
  }
  if (map.size !== effectiveCount) {
    throw Object.assign(new Error(`A cópia compacta não confere com o total oficial (cópia: ${map.size}; Firebase: ${count}). Recuperação interrompida para evitar uma base incompleta; nenhuma leitura completa foi realizada.`), {
      code: 'CAIXAS_SNAPSHOT_MISMATCH', snapshotCount: map.size, sourceCount: count
    });
  }
  return Array.from(map.values());
}

/** Usado somente após confirmar a gravação de TODOS os registros do backup. */
export async function checkpointCaixasRestauradas(items: any[]): Promise<boolean> {
  const unique = new Map(items.map(item => [item.id, cleanForFirestore(item)]));
  if ([...unique.values()].some(item => !item.id || !item.caixa)) throw new Error('Backup de caixas inválido.');
  const cached = await loadDurableCaixasFromUpstash();
  const before = await getCaixasRevision();
  const count = (await getCountFromServer(collection(getFirestoreDb(), 'caixas_base'))).data().count;
  if (count !== unique.size || before !== await getCaixasRevision()) return false;
  return saveDurableCaixasToUpstash({ revision: before, items: [...unique.values()] }, cached?.revision || null);
}

/** Fonte e versão mudam juntas; queda no Redis fica detectável na próxima validação. */
async function mutateCaixas(items: any[], deletedIds: string[] = []): Promise<void> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Banco de dados Firestore não conectado.');
  const versionRef = doc(db, 'config', 'caixas_base_revision');
  const token = randomUUID();
  const expected=firebasePrimaryTarget()?migratedCaixasCache?.revision:undefined;
  if(firebasePrimaryTarget()){
    currentMigrationCertificate();if(!expected)throw Error('Base canônica ainda não recuperada.');
    const byCode=new Map(migratedCaixasCache.items.map(row=>[row.caixa.trim().toUpperCase(),row.id]));
    const seen=new Set<string>();
    for(const row of items){const code=String(row.caixa||'').trim().toUpperCase();if(!code||seen.has(code)||byCode.has(code)&&byCode.get(code)!==row.id)throw Object.assign(Error('Caixa já existe com outro ID; recarregue a base.'),{statusCode:409});seen.add(code);}
  }
  const { before, after } = await runTransaction(db, async transaction => {
    const version = await transaction.get(versionRef);
    const before = version.exists() ? version.data().revision : CAIXAS_INITIAL_REVISION;
    if(expected&&before!==expected)throw Object.assign(Error('Base alterada durante a operação; repita a mesma lista.'),{statusCode:409});
    const sequence = revisionSequence(before) + 1;
    const after = `${sequence}:${token}`;
    for (const item of items) transaction.set(doc(db, 'caixas_base', item.id), item, { merge: true });
    for (const id of deletedIds) transaction.delete(doc(db, 'caixas_base', id));
    transaction.set(versionRef, { revision: after, updatedAt: new Date().toISOString() });
    transaction.set(doc(db, 'caixas_base_changes', after), { sequence, revision: after, items, deletedIds });
    return { before, after };
  });
  if(firebasePrimaryTarget())operationalRevision={value:after,until:Date.now()+30000};
  recordDbUsage('Firebase / alteração da Base Geral',{writes:items.length+2});
  if(!firebasePrimaryTarget())await patchDurableCaixasInUpstash(before, after, items, deletedIds);
  else if(migratedCaixasCache?.revision===before){
    const map=new Map(migratedCaixasCache.items.map(row=>[row.id,row]));
    for(const row of items)map.set(row.id,row);for(const id of deletedIds)map.delete(id);
    migratedCaixasCache={revision:after,items:[...map.values()]};
  }
}

/** Recupera a fonte permanente em páginas limitadas, sem depender do cache. */
export async function lerColecaoCompletaCaixasFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível para recuperar a Base Geral.');

  const items: any[] = [];
  let cursor: any = null;
  const pageSize = 500;
  while (true) {
    const constraints: import('firebase/firestore').QueryConstraint[] = [orderBy(documentId()), limit(pageSize)];
    if (cursor) constraints.push(startAfter(cursor));
    const page = await getDocs(query(collection(db, 'caixas_base'), ...constraints));
    for (const item of page.docs) {
      if (!item.id.startsWith('_')) items.push({ ...item.data(), id: item.id });
    }
    if (page.size < pageSize) break;
    cursor = page.docs[page.docs.length - 1];
  }
  return items;
}

// Full, bounded, server-confirmed recovery of small operational collections.
async function recoverOperationalCollection(name:string,filters:any[]=[],ordering:any[]=[orderBy(documentId())],maximumRows?:number):Promise<any[]> {
 const db=getFirestoreDb();
 if(!db)throw Error('Firebase indisponível para recuperação operacional.');
 const docs=await recoverFirestorePages<any>(async(after,pageSize)=>{
  const page=await getDocsFromServer(query(collection(db,name),...filters,...ordering,...(after?[startAfter(after)]:[]),limit(pageSize)));
  return page.docs;
 },{pageSize:250,maxPages:maximumRows===undefined?40:Math.ceil(maximumRows/250),maximumRows});
 return docs.filter(d=>!d.id.startsWith('_')).map(d=>({...d.data(),id:d.id}));
}
export async function carregarTodosSupervisoresFirestore(): Promise<any[]> {
 return recoverOperationalCollection('supervisores');
}
export async function carregarTodosSeparadoresFirestore(): Promise<any[]> {
 return recoverOperationalCollection('separadores');
}

/** Recuperação apenas de lançamentos; nunca consulta caixas_base. Falhas não viram lista vazia. */
export async function recuperarLancamentosFirestore(month?: string): Promise<any[]> {
  if(firebasePrimaryTarget()){
    const rows=await recoverMigratedLaunches();
    return month?rows.filter(row=>row.data.slice(0,7)===month):rows;
  }
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase indisponível para recuperar lançamentos.');
  const col = collection(db, 'lancamentos');
  let constraints: any[] = [orderBy(documentId())];
  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Mês inválido.');
    const [year, m] = month.split('-').map(Number);
    const next = m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
    constraints = [where('data', '>=', month), where('data', '<', next), orderBy('data'), orderBy(documentId())];
  }
  const rows: any[] = [];
  let cursor: any;
  do {
    const page = await getDocsFromServer(query(col, ...constraints, ...(cursor ? [startAfter(cursor)] : []), limit(500)));
    for (const item of page.docs) if (!item.id.startsWith('_')) rows.push({ ...item.data(), id: item.id });
    if (page.size < 500) break;
    cursor = page.docs[page.docs.length - 1];
  } while (true);
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw new Error('IDs duplicados na recuperação dos lançamentos.');
  return rows;
}

export async function carregarTodosLancamentosFirestore(maxCount:number=2000):Promise<any[]> {
 if(!Number.isSafeInteger(maxCount)||maxCount<1||maxCount>10000)throw Error('Limite de lançamentos inválido.');
 return recoverOperationalCollection('lancamentos',[],[orderBy('data','desc'),orderBy(documentId())],maxCount);
}

export async function carregarTodosTemposOciososFirestore(): Promise<any[]> {
 return recoverOperationalCollection('tempos_ociosos');
}

export async function carregarTodosTemposOperacaoFirestore(maxRecords:number=1000):Promise<any[]> {
 if(!Number.isSafeInteger(maxRecords)||maxRecords<1||maxRecords>10000)throw Error('Limite de tempos inválido.');
 return recoverOperationalCollection('tempos_operacao',[],[orderBy(documentId())],maxRecords);
}

export async function recuperarReiniciosFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase indisponível para recuperar zeragens.');
  const rows: any[] = [];
  let cursor: any;
  do {
    const page = await getDocsFromServer(query(collection(db, 'reinicios_produtividade'),
      orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
    for (const item of page.docs) if (!item.id.startsWith('_')) rows.push({ ...item.data(), id: item.id });
    if (page.size < 500) break;
    cursor = page.docs[page.docs.length - 1];
  } while (true);
  return rows;
}

export async function carregarTodosReiniciosProdutividadeFirestore(maxRecords: number = 500): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const colRef = collection(db, 'reinicios_produtividade');
    const q = query(colRef, limit(maxRecords));
    const snap = await getDocs(q);
    const docs = snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    console.log(`🔥 [Firestore] ${docs.length} registros de reinício de produtividade carregados.`);
    return docs;
  } catch (err) {
    console.warn('🔥 [Firestore] Aviso ao carregar reinicios_produtividade:', err);
    return [];
  }
}

export async function syncFromFirestore(options?: SyncOptions): Promise<any | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const result: Record<string, any> = {};

    // 1. Supervisores (carrega todos os cadastros oficiais)
    result['supervisores'] = await carregarTodosSupervisoresFirestore();

    // 2. Separadores (carrega todos os colaboradores oficiais)
    result['separadores'] = await carregarTodosSeparadoresFirestore();
    try { result['estados_atividade'] = await carregarEstadosAtividadeFirestore(); }
    catch { console.warn('Estado de atividade indisponível no Firestore durante a sincronização.'); }

    // Um único documento preserva o corte histórico após reinícios do servidor.
    try {
      const controle = await getDoc(doc(db, 'config', 'metricas_controle'));
      if (controle.exists()) result['corte_metricas_data'] = controle.data().corte_metricas_data;
    } catch (error) { console.warn('Não foi possível conferir corte de métricas; preservando cópia local.', error); }

    // 3. Tempos Ociosos
    result['tempos_ociosos'] = await carregarTodosTemposOciososFirestore();

    // 3.5 Tempos de Operação (Intervalo entre lotes bipados)
    result['tempos_operacao'] = await carregarTodosTemposOperacaoFirestore(1000);
    // Deletion markers must survive the rolling 1000-record history window.
    const deletedLots = await recoverOperationalCollection('tempos_operacao',[where('loteExcluido','==',true)]);
    const operationMap = new Map(result['tempos_operacao'].map((t: any) => [t.id, t]));
    deletedLots.forEach(item => operationMap.set(item.id,item));
    result['tempos_operacao'] = Array.from(operationMap.values());

    // 3.8 Reinícios de Produtividade (Persistência permanente de zeragens)
    if (!options?.skipReinicios) result['reinicios_produtividade'] = await recuperarReiniciosFirestore();

    // A recuperação das caixas é independente: uma cópia incompleta não apaga os demais cadastros.
    try {
      result['caixas_base'] = options?.skipCaixasBaseIfHasLocal ? [] : await carregarTodasCaixasFirestore();
    } catch (error: any) {
      result['caixas_base_status'] = {
        ready: false,
        error: error?.message || 'Recuperação de caixas indisponível.',
        snapshotCount: error?.snapshotCount,
        sourceCount: error?.sourceCount
      };
      console.error('Base Geral não recuperada; continuando os demais dados:', error);
    }

    // 5. Lançamentos
    if (!options?.skipLancamentos) result['lancamentos'] = options?.recoverAllLancamentos
      ? await recuperarLancamentosFirestore()
      : await carregarTodosLancamentosFirestore(options?.maxLancamentos || 2000);

    console.log(`⚡ [Firestore Sincronização Concluída] Supervisores: ${result['supervisores'].length}, Separadores: ${result['separadores'].length}, Caixas: ${(result['caixas_base'] || []).length}, Lançamentos: ${result['lancamentos']?.length ?? 'indisponíveis'}.`);
    return result;
  } catch (error) {
    if(activateFirestoreQuotaContingency(error))console.warn('[Contingência] Cota esgotada durante sincronização inicial; recuperação restrita pelo Upstash necessária.');
    else console.error('Error syncing from Firebase Firestore:', error);
    return null;
  }
}

function cleanForFirestore(obj: any): any {
  if (obj === null || typeof obj !== 'object') return obj ?? null;
  if (Array.isArray(obj)) return obj.map(cleanForFirestore);
  const cleaned: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      cleaned[key] = cleanForFirestore(val);
    }
  }
  return cleaned;
}

/** Exclui somente tempos no escopo solicitado; nunca consulta caixas ou lançamentos. */
export async function excluirTemposOperacaoFirestore(filtro: { inicio?: string; fimExclusivo: string; operadorId?: string }): Promise<number> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase indisponível. Exclusão não confirmada.');
  if (!Number.isFinite(Date.parse(filtro.fimExclusivo)) || (filtro.inicio && !Number.isFinite(Date.parse(filtro.inicio)))) throw new Error('Período de exclusão inválido.');
  let total = 0;
  while (true) {
    const constraints: any[] = [where('timestampConfirmacao', '<', filtro.fimExclusivo)];
    if (filtro.inicio) constraints.push(where('timestampConfirmacao', '>=', filtro.inicio));
    if (filtro.operadorId) constraints.push(where('operadorId', '==', filtro.operadorId));
    const page = await getDocs(query(collection(db, 'tempos_operacao'), ...constraints, limit(400)));
    if (page.docs.length === 0) return total;
    const batch = writeBatch(db);
    for (const record of page.docs) batch.delete(record.ref);
    await batch.commit();
    total += page.docs.length;
    if (page.docs.length < 400) return total;
  }
}

export async function salvarEstadoAtividadeFirestore(estado: { operadorId: string }) {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível para registrar a atividade.');
  await setDoc(doc(db, 'config', 'estados_atividade_operadores'), {
    estados: { [estado.operadorId]: cleanForFirestore(estado) }
  }, { merge: true });
}

export async function carregarEstadosAtividadeFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível para recuperar a atividade.');
  const snapshot = await getDocFromServer(doc(db, 'config', 'estados_atividade_operadores'));
  return Object.values(snapshot.data()?.estados || {});
}

export async function saveDocumentToFirestore(collectionName: string, docId: string, data: any): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error('Banco de dados Firestore não conectado.');
  }

  try {
    const docRef = doc(db, collectionName, docId);
    // Preserva o id permanentemente no documento
    const dataWithId = { ...data, id: docId };
    const cleaned = cleanForFirestore(dataWithId);
    if (collectionName === 'caixas_base') await mutateCaixas([cleaned]);
    else if(collectionName==='lancamentos'&&firebasePrimaryTarget())await mutateMigratedLaunches([cleaned]);
    else {await setDoc(docRef, cleaned, { merge: true });recordDbUsage('Firebase / documento '+collectionName,{writes:1});}
    console.log(`🔥 [Firestore] Documento ${docId} persistido com sucesso em [${collectionName}]`);
    return true;
  } catch (error: any) {
    console.error(`Erro ao salvar documento ${docId} em ${collectionName}:`, error);
    throw new Error(`Falha na persistência do Firestore [${collectionName}]: ${error?.message || error}`);
  }
}

export async function deleteDocumentFromFirestore(collectionName: string, docId: string): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error('Banco de dados Firestore não conectado.');
  }

  try {
    const docRef = doc(db, collectionName, docId);
    if (collectionName === 'caixas_base') await mutateCaixas([], [docId]);
    else if(collectionName==='lancamentos'&&firebasePrimaryTarget())await mutateMigratedLaunches([],[docId]);
    else await deleteDoc(docRef);
    console.log(`🔥 [Firestore] Documento ${docId} excluído permanentemente de [${collectionName}]`);

    // Para coleções de cadastro (separadores, supervisores), verifica se há registros remanescentes com esse id
    if (collectionName === 'separadores' || collectionName === 'supervisores') {
      try {
        while (true) {
          const snap = await getDocsFromServer(query(
            collection(db, collectionName), where('id', '==', docId), limit(400)
          ));
          if (!snap.size) break;
          const batch = writeBatch(db);
          snap.docs.forEach(item => batch.delete(item.ref));
          await batch.commit();
          console.log(`🔥 [Firestore] ${snap.size} documento(s) duplicado(s) removido(s) de [${collectionName}]`);
          if (snap.size < 400) break;
        }
      } catch (cleanupError) {
        // Primary deletion is already confirmed; duplicate cleanup stays best-effort.
        console.warn(`Não foi possível limpar duplicados de [${collectionName}] sem consulta completa:`, cleanupError);
      }
    }

    return true;
  } catch (error: any) {
    console.error(`Erro ao excluir documento ${docId} de ${collectionName}:`, error);
    throw new Error(`Falha na exclusão do Firestore [${collectionName}]: ${error?.message || error}`);
  }
}

export async function batchDeleteFromFirestore(collectionName: string, docIds: string[]) {
  const db = getFirestoreDb();
  if (!db) throw new Error('Banco de dados Firestore não conectado.');
  if (docIds.length === 0) return;

  try {
    const chunkSize = collectionName==='lancamentos'&&firebasePrimaryTarget()?150:400;
    for (let i = 0; i < docIds.length; i += chunkSize) {
      const chunk = docIds.slice(i, i + chunkSize);
      if (collectionName === 'caixas_base') { await mutateCaixas([], chunk); continue; }
      if(collectionName==='lancamentos'&&firebasePrimaryTarget()){await mutateMigratedLaunches([],chunk);continue;}
      const batch = writeBatch(db);
      for (const id of chunk) {
        const docRef = doc(db, collectionName, id);
        batch.delete(docRef);
      }
      await batch.commit();
    }
    console.log(`🔥 [Firestore] Batch deleted ${docIds.length} documents from [${collectionName}]`);
  } catch (error) {
    console.error(`Error in batch delete from Firestore ${collectionName}:`, error);
    throw error;
  }
}

export async function batchSaveToFirestore(collectionName: string, items: { id: string; [key: string]: any }[]): Promise<number> {
  const db = getFirestoreDb();
  if (!db || items.length === 0) return 0;

  try {
    // Firestore batch limit is 500 operations
    const chunkSize = collectionName==='lancamentos'&&firebasePrimaryTarget()?150:400;
    let saved = 0;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      if (collectionName === 'caixas_base') {
        await mutateCaixas(chunk.map(item => cleanForFirestore(item)));
        saved += chunk.length;
        continue;
      }
      if(collectionName==='lancamentos'&&firebasePrimaryTarget()){
        await mutateMigratedLaunches(chunk.map(item=>cleanForFirestore(item)));saved+=chunk.length;continue;
      }
      const batch = writeBatch(db);
      for (const item of chunk) {
        const docRef = doc(db, collectionName, item.id);
        const { id, ...data } = item;
        const cleaned = cleanForFirestore(data);
        batch.set(docRef, cleaned, { merge: true });
      }
      await batch.commit();
      recordDbUsage('Firebase / lote '+collectionName,{writes:chunk.length});
      saved += chunk.length;
    }
    console.log(`🔥 [Firestore Persistência] Gravados ${saved} itens na coleção [${collectionName}].`);
    return saved;
  } catch (error) {
    console.error(`Erro crítico no batchSaveToFirestore [${collectionName}]:`, error);
    throw error;
  }
}

export function getFirebaseConfigDetails() {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const rawConfig = fs.readFileSync(configPath, 'utf-8');
    const config = selectFirestoreProject(JSON.parse(rawConfig),process.env);
    return {
      projectId: config.projectId,
      firestoreDatabaseId: config.firestoreDatabaseId || '(default)',
      authDomain: config.authDomain,
      storageBucket: config.storageBucket
    };
  } catch {
    return null;
  }
}

// -------------------------------------------------------------
// FIRESTORE: Rota 1 - Bipar produto individual
// -------------------------------------------------------------
export async function biparProduto(item: { codigo: string; validade: string; operador?: string }): Promise<string> {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error('Firestore não inicializado');
  }

  const colRef = collection(db, 'produtos');
  const docRef = doc(colRef);
  await setDoc(docRef, {
    codigo: item.codigo,
    validade: item.validade,
    operador: item.operador || 'Sistema',
    criadoEm: new Date().toISOString()
  });

  console.log(`🔥 [Firestore] Produto individual bipado gravado: ID ${docRef.id}, Código: ${item.codigo}`);
  return docRef.id;
}

// -------------------------------------------------------------
// FIRESTORE: Rota 2 - Lote de produtos (Batch Write até 500 por transação)
// -------------------------------------------------------------
export async function salvarProdutosLote(produtos: Array<{ codigo: string; validade: string; operador?: string }>) {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore não inicializado');
  const batch = writeBatch(db);
  const col = collection(db, 'produtos');
  const criadoEm = new Date().toISOString();
  const saved = produtos.map(item => {
    const ref = doc(col);
    const produto = { id: ref.id, codigo: item.codigo, validade: item.validade, operador: item.operador || 'Sistema', criadoEm };
    batch.set(ref, produto);
    return produto;
  });
  await batch.commit();
  return saved;
}

export async function alterarProdutoFirestore(id: string, updates?: Record<string, string>) {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore não inicializado');
  const ref = doc(db, 'produtos', id);
  return runTransaction(db, async tx => {
    const current = await tx.get(ref);
    if (!current.exists()) return null;
    const product = { ...current.data(), ...updates, id };
    if (updates) tx.update(ref, updates);
    else tx.delete(ref);
    return product as { id:string; codigo:string; validade:string; operador:string; criadoEm:string };
  });
}

// -------------------------------------------------------------
// FIRESTORE: Rota 3 - Listagem ordenada por validade com limite
// -------------------------------------------------------------
export async function listarProdutos(limite: number = 50): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore não inicializado');
  const q = query(collection(db, 'produtos'), orderBy('validade', 'asc'), limit(Math.min(Math.max(1, limite), 50)));
  const snapshot = await getDocsFromServer(q);
  return snapshot.docs.map(docSnap => ({ ...docSnap.data(), id: docSnap.id }));
}

// -------------------------------------------------------------
// FIRESTORE: Rota /api/caixas - Paginação por Cursor (startAfter)
// -------------------------------------------------------------
export async function listarCaixasCursor(ultimoId?: string, limite: number = 50): Promise<{
  caixas: any[];
  ultimoId: string | null;
  temMais: boolean;
}> {
  const db = getFirestoreDb();
  if (!db) {
    return { caixas: [], ultimoId: null, temMais: false };
  }

  try {
    const limiteSeguro = Math.min(Math.max(1, limite || 50), 50);
    const collectionName = 'caixas_base';
    const colRef = collection(db, collectionName);
    
    // A document-ID order makes cursor pages stable. Use the last returned ID
    // directly as the cursor, avoiding an extra document lookup on every page.
    const constraints: any[] = [orderBy(documentId())];
    if (ultimoId) constraints.push(startAfter(ultimoId));
    constraints.push(limit(limiteSeguro + 1));
    const snapshot = await getDocs(query(colRef, ...constraints));
    const scannedDocs = snapshot.docs.slice(0, limiteSeguro);
    const caixas = scannedDocs
      .filter(docSnap => !docSnap.id.startsWith('_meta'))
      .map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

    const ultimoDocRetornado = scannedDocs[scannedDocs.length - 1];
    const novoUltimoId = ultimoDocRetornado ? ultimoDocRetornado.id : null;
    const temMais = snapshot.docs.length > limiteSeguro;

    return {
      caixas,
      ultimoId: novoUltimoId,
      temMais
    };
  } catch (err) {
    console.error('Erro ao consultar caixas com cursor no Firestore:', err);
    throw err;
  }
}
export async function carregarZeragensMetricas(): Promise<
  import('../src/types').RegistroZeragemMetricas[]
> {
  const firestore = getFirestoreDb();

  if (!firestore) {
    throw new Error('Banco indisponível para carregar as zeragens.');
  }

  const snapshot = await getDocs(
    collection(firestore, 'zeragens_metricas')
  );

  return snapshot.docs.map((documento) => ({
    ...documento.data(),
    id: documento.id
  })) as import('../src/types').RegistroZeragemMetricas[];
}

export async function salvarZeragemMetricas(
  registro: import('../src/types').RegistroZeragemMetricas
): Promise<void> {
  const firestore = getFirestoreDb();

  if (!firestore) {
    throw new Error('Banco indisponível. A zeragem não foi salva.');
  }

  await setDoc(
    doc(firestore, 'zeragens_metricas', registro.id),
    registro
  );
}


/** Atomic deletion of selected launches and invalidation of emptied confirmations. */
export async function excluirLancamentosConfirmados(ids: string[], lotes: {operadorId: string; loteId: string; timestampConfirmacao: string}[]) {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore indisponível. Exclusão não confirmada.');
  if(ids.length>500)throw new Error('Seleção muito grande. Exclua menos lançamentos por vez.');
  const marks: any[] = [];
  const expectedTimes=new Map<string,any|null>();
  let readPages=0;
  for (const lote of lotes) {
    let matched = false;
    let cursor: any = null;
    do {
      if(++readPages>25)throw Object.assign(Error('Consulta de tempos excedeu o limite seguro. Exclua menos lotes por vez.'),{statusCode:503});
      const constraints:any[]=[where('loteId','==',lote.loteId),orderBy(documentId()),limit(400)];
      if(cursor)constraints.push(startAfter(cursor));
      const snap=await getDocsFromServer(query(collection(db,'tempos_operacao'),...constraints));
      for (const item of snap.docs) {
        const data=item.data();
        if(data.operadorId===lote.operadorId){
          if(expectedTimes.has(item.id))throw Object.assign(Error('Tempo repetido na seleção.'),{statusCode:409});
          expectedTimes.set(item.id,data);
          marks.push({...data,id:item.id,loteExcluido:true});matched=true;
          // Do not start the deletion if all writes cannot fit atomically.
          if(ids.length+marks.length>500)throw new Error('Seleção muito grande. Exclua menos lançamentos por vez.');
        }
      }
      cursor=snap.docs.length===400?snap.docs[snap.docs.length-1]:null;
    } while(cursor);
    if (!matched) {
      const id=`deleted_${encodeURIComponent(lote.operadorId)}_${lote.loteId}`;
      if(expectedTimes.has(id))throw Object.assign(Error('Tempo repetido na seleção.'),{statusCode:409});
      expectedTimes.set(id,null);
      marks.push({...lote,id,loteExcluido:true});
    }
    if(ids.length+marks.length>500)throw new Error('Seleção muito grande. Exclua menos lançamentos por vez.');
  }
  if (ids.length + marks.length > 500) throw new Error('Seleção muito grande. Exclua menos lançamentos por vez.');
  return runTransaction(db,async tx=>{
    const hybridRevision=await readHybridMutationRevision(tx,db);
    const prepared=firebasePrimaryTarget()?await prepareLaunchJournal(tx,db,[],ids):null;
    // A page can become stale before the write. Reread the actual documents in
    // the committing transaction and refuse to overwrite concurrent changes.
    for(const [id,expected] of expectedTimes){
      const current=await tx.get(doc(db,'tempos_operacao',id));
      if(expected===null?current.exists():!current.exists()||!isDeepStrictEqual(current.data(),expected))
        throw Object.assign(Error('Tempo alterado durante a exclusão; recarregue e tente novamente.'),{statusCode:409});
    }
    ids.forEach(id=>tx.delete(doc(db,'lancamentos',id)));
    marks.forEach(item=>tx.set(doc(db,'tempos_operacao',item.id),item));
    await applyHybridMutationRevision(tx,hybridRevision);
    applyLaunchJournal(tx,db,prepared,ids.length+marks.length+(hybridRevision?1:0));return marks;
  });
}


/** The only opt-in handoff reader. The source journals remain untouched. */
export async function verifyMigrationHandoff(client:any){
 if(!firebasePrimaryTarget())throw Error('Destino da migração não está selecionado.');
 const database=getFirestoreDb();if(!database||!isFirestoreIdentityReady())throw Error('Identidade Firebase não validada.');
 const snapshot=await getDocFromServer(doc(database,'config','migration_authority_v1'));
 if(!snapshot.exists())throw Error('Migração canônica ainda não publicada.');
 const value=snapshot.data();
 const {validateMigrationCertificate}=await import('./migrationAuthority');
 const proof=validateMigrationCertificate(value);
 const base=await client.hmget('base:caixas:v2','__revision','__count');
 const overlay=await client.hmget('base:caixas:redis_primary:v1','__revision','__count','__source_revision','__receipts');
 const journal=await client.hget('upstash:lancamentos:contingencia:v1','__revision');
 if(base[0]!==proof.source.baseRevision||Number(base[1])!==proof.source.baseCount||overlay[0]!==proof.source.overlayRevision||overlay[2]!==base[0]||Number(overlay[1])!==proof.source.overlayCount||Number(overlay[3])!==proof.source.overlayReceipts||String(journal)!==proof.source.journalRevision)throw Object.assign(Error('A fonte Redis mudou após a conciliação. Transferência recusada.'),{code:'MIGRATION_SOURCE_CHANGED'});
 resourceBudgetInheritance(proof.budget);
 return acceptMigrationCertificate(value);
}
function resourceBudgetInheritance(budget:{day:string;reads:number;writes:number}){
 // The runtime ledger already includes its own startup reads. Import reservations
 // become an explicit baseline, not a second independent free allowance.
 resourceBudget.inheritFirestoreBudget(budget.day,budget.reads,budget.writes);
}
let migratedCaixasCache:{revision:string;items:any[]}|undefined;
async function recoverMigratedCaixas(){
 const proof=currentMigrationCertificate(),database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
 for(let attempt=0;attempt<2;attempt++){
  const revision=await getCaixasRevision();
  if(migratedCaixasCache?.revision===revision)return migratedCaixasCache;
  if(!migratedCaixasCache){
   const prefix=proof.compactDigest,manifest=await getDocFromServer(doc(database,'_canonical_caixas_snapshots',prefix));
   if(!manifest.exists())throw Error('Cópia canônica de caixas indisponível.');
   const items=await recoverBoxesSnapshot(manifest.data(),async index=>{
    const part=await getDocFromServer(doc(database,'_canonical_caixas_snapshots',prefix+'-p'+index));if(!part.exists())throw Error('Parte canônica ausente.');return part.data();
   });
   if(items.length!==proof.boxCount)throw Error('Contagem canônica de caixas divergente.');
   migratedCaixasCache={revision:proof.caixasRevision,items};
  }
  const previous=migratedCaixasCache;
  const items=revision===previous.revision?previous.items:await recuperarMudancasCaixas(previous.items,previous.revision,revision);
  if(revision!==await getCaixasRevision())continue;
  return migratedCaixasCache={revision,items};
 }
 throw Error('Base Firebase mudou durante a recuperação; nenhum estado parcial foi publicado.');
}
/** Recovery reads immutable durable parts, never live RAM rows that UI edits may mutate. */
async function recoverLaunchState(){
 currentMigrationCertificate();const database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
 for(let attempt=0;attempt<3;attempt++){
  const reference=doc(database,'config','lancamentos_recovery_revision'),header=await getDocFromServer(reference),version=header.data();
  if(!header.exists()||!Number.isSafeInteger(version.sequence)||version.sequence<0||!version.snapshot)throw Error('Checkpoint de lançamentos ausente.');
  const manifest=await getDocFromServer(doc(database,'_launch_snapshots',version.snapshot));if(!manifest.exists())throw Error('Snapshot de lançamentos indisponível.');
  const rows=await recoverLaunchSnapshot(manifest.data(),async index=>{
   const part=await getDocFromServer(doc(database,'_launch_snapshots',version.snapshot+'-p'+index));if(!part.exists())throw Error('Parte de lançamentos ausente.');return part.data();
  });
  const baseSequence=manifest.data().sequence;
  if(!Number.isSafeInteger(baseSequence)||baseSequence<0||baseSequence>version.sequence||version.sequence-baseSequence>5000)throw Error('Sequência de recuperação fora do limite preventivo.');
  const changes=version.sequence===baseSequence?[]:await recoverOperationalCollection('lancamentos_changes',[where('sequence','>',baseSequence),where('sequence','<=',version.sequence)],[orderBy('sequence')]);
  const recovered=applyLaunchChanges(rows,changes,baseSequence,version.sequence,version.revision),after=await getDocFromServer(reference);
  if(after.data()?.revision!==version.revision||after.data()?.snapshot!==version.snapshot)continue;
  return {rows:recovered,version,baseSequence};
 }
 throw Error('Lançamentos alterados durante recuperação; nenhum histórico parcial foi liberado.');
}
export async function recoverMigratedLaunches(){return (await recoverLaunchState()).rows;}
let compactionFlight:Promise<void>|undefined;
/** Immutable checkpoints + atomic pointer. Newer journal suffixes are never overwritten. */
export function compactMigratedLaunches(){
 if(!firebasePrimaryTarget())return Promise.resolve();
 if(compactionFlight)return compactionFlight;
 compactionFlight=(async()=>{
  const database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
  const head=await getDocFromServer(doc(database,'config','lancamentos_recovery_revision'));
  if(!head.exists())throw Error('Checkpoint ausente.');
  const meta=await getDocFromServer(doc(database,'_launch_snapshots',head.data().snapshot));
  if(!meta.exists())throw Error('Manifesto ausente.');
  if(head.data().sequence-meta.data().sequence<128)return;
  const state=await recoverLaunchState();
  const {buildPartitionedSnapshot}=await import('./launchSnapshotRecovery');
  const checkpoint=buildPartitionedSnapshot(state.rows,'launches',state.version.sequence,state.version.revision);
  for(let i=0;i<checkpoint.parts.length;i++)await setDoc(doc(database,'_launch_snapshots',checkpoint.manifest.digest+'-p'+i),checkpoint.parts[i]);
  await setDoc(doc(database,'_launch_snapshots',checkpoint.manifest.digest),checkpoint.manifest);
  await runTransaction(database,async tx=>{
   const ref=doc(database,'config','lancamentos_recovery_revision'),current=await tx.get(ref);
   if(!current.exists()||current.data().sequence<state.version.sequence)throw Error('Revisão de compactação divergente.');
   if(current.data().snapshot!==state.version.snapshot)return;
   tx.set(ref,{...current.data(),snapshot:checkpoint.manifest.digest});
  });
 })().finally(()=>{compactionFlight=undefined;});return compactionFlight;
}
export async function carregarEstadoMigradoFirestore(){
 const database=getFirestoreDb();currentMigrationCertificate();if(!database)throw Error('Firestore indisponível.');
 const [supervisores,separadores,caixas,lancamentos,tempos_ociosos,tempos_operacao,reinicios,produtos,atividade,controle,config,pending,exclusoes]=await Promise.all([
  carregarTodosSupervisoresFirestore(),carregarTodosSeparadoresFirestore(),recoverMigratedCaixas(),recoverMigratedLaunches(),carregarTodosTemposOciososFirestore(),
  recoverOperationalCollection('tempos_operacao'),recuperarReiniciosFirestore(),recoverOperationalCollection('produtos'),
  getDocFromServer(doc(database,'config','estados_atividade_operadores')),getDocFromServer(doc(database,'config','metricas_controle')),
  getDocFromServer(doc(database,'config','tempos_operacao')),getDocFromServer(doc(database,'config','migration_pending_caixas')),
  getDocFromServer(doc(database,'config','intervalos_excluidos'))
 ]);
 if(!Array.isArray(exclusoes.data()?.registros)||!atividade.exists()||!supervisores.length||supervisores.some(s=>!s.id||!s.email||!s.passwordHash||!s.passwordSalt)||!controle.exists()||!config.exists()||!pending.exists()||!exclusoes.exists())throw Error('Recuperação de cadastros/controles incompleta.');
 const raw=pending.data().payload;if(typeof raw!=='string'||createHash('sha256').update(raw).digest('hex')!==currentMigrationCertificate().pendingDigest)throw Error('Complemento de caixas sem prova de integridade.');
 return {data:{supervisores,separadores,caixas_base:caixas.items,lancamentos,tempos_ociosos,tempos_operacao,reinicios_produtividade:reinicios,produtos,
  estados_atividade:Object.values(atividade.data()?.estados||{}),config_tempos_operacao:config.data(),...controle.data(),
  corte_metricas_data:controle.data().corte_metricas_data||'',exclusoes_metricas_antigas:controle.data().exclusoes_metricas_antigas||[]},revision:caixas.revision,pendingRaw:raw,exclusoes:exclusoes.data().registros||[]};
}
export async function mutateMigratedLaunches(items:any[],deletedIds:string[]=[]){
 const database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
 return runTransaction(database,async tx=>{
  const hybridRevision=await readHybridMutationRevision(tx,database);
  const prepared=await prepareLaunchJournal(tx,database,items,deletedIds);
  for(const row of items)tx.set(doc(database,'lancamentos',row.id),cleanForFirestore(row));
  for(const id of deletedIds)tx.delete(doc(database,'lancamentos',id));
  await applyHybridMutationRevision(tx,hybridRevision);
  applyLaunchJournal(tx,database,prepared,items.length+deletedIds.length+(hybridRevision?1:0));
 });
}

export async function carregarIntervalosExcluidosMigrados(){
 const database=getFirestoreDb();currentMigrationCertificate();if(!database)throw Error('Firestore indisponível.');
 const snapshot=await getDocFromServer(doc(database,'config','intervalos_excluidos'));
 const records=snapshot.data()?.registros;
 if(!snapshot.exists()||!Array.isArray(records)||records.some(r=>!r.operadorId||!r.intervaloId||!r.administradorId||!Number.isFinite(Date.parse(r.excluidoEm))))throw Error('Histórico de exclusões de intervalos inválido.');
 return records;
}
export async function salvarIntervalosExcluidosMigrados(records:any[]){
 const database=getFirestoreDb();currentMigrationCertificate();if(!database)throw Error('Firestore indisponível.');
 return runTransaction(database,async tx=>{
  const ref=doc(database,'config','intervalos_excluidos'),snapshot=await tx.get(ref),current=snapshot.data()?.registros;
  if(!snapshot.exists()||!Array.isArray(current))throw Error('Histórico de exclusões ausente.');
  const map=new Map(current.map(row=>[JSON.stringify([row.operadorId,row.intervaloId]),row]));
  for(const row of records)map.set(JSON.stringify([row.operadorId,row.intervaloId]),row);
  const registros=[...map.values()];if(Buffer.byteLength(JSON.stringify(registros))>700000)throw Error('Histórico de intervalos atingiu limite preventivo.');
  tx.set(ref,{registros});
 });
}

/** One durable reset: marker, physical intervals, activity and cursors commit together. */
export async function resetMigratedMetrics(marker:any,timeIds:string[],states:any[],operatorIds:string[]){
 const database=getFirestoreDb();currentMigrationCertificate();if(!database)throw Error('Firestore indisponível.');
 if(timeIds.length+operatorIds.length+2>500)throw Error('Seleção de reinício muito grande; reduza o período.');
 await runTransaction(database,async tx=>{
  const ref=doc(database,'reinicios_produtividade',marker.id),old=await tx.get(ref);
  if(old.exists()){if(JSON.stringify(old.data())!==JSON.stringify(marker))throw Error('Reinício divergente.');return;}
  const hybridRevision=await readHybridMutationRevision(tx,database);
  if(timeIds.length+operatorIds.length+2+(hybridRevision?1:0)>500)throw Error('Seleção de reinício muito grande; reduza o período.');
  const activityRef=doc(database,'config','estados_atividade_operadores'),activity=await tx.get(activityRef);
  if(!activity.exists())throw Error('Estados de atividade ausentes.');
  const estados={...activity.data().estados};for(const state of states)estados[state.operadorId]=cleanForFirestore(state);
  for(const id of timeIds)tx.delete(doc(database,'tempos_operacao',id));
  for(const id of operatorIds)tx.delete(doc(database,'config','ultimo_lote_'+createHash('sha256').update(id).digest('hex')));
  tx.set(ref,cleanForFirestore(marker));tx.set(activityRef,{estados});
  await applyHybridMutationRevision(tx,hybridRevision);
 });
}

export async function compactMigratedBoxes(){
 if(!firebasePrimaryTarget())return;const database=getFirestoreDb();if(!database)throw Error('Firestore indisponível.');
 const pointerRef=doc(database,'config','caixas_recovery_snapshot'),pointer=await getDocFromServer(pointerRef);
 if(!pointer.exists())throw Error('Checkpoint de caixas ausente.');
 const prefix=pointer.data().snapshot,manifest=await getDocFromServer(doc(database,'_canonical_caixas_snapshots',prefix));
 if(!manifest.exists())throw Error('Manifesto de caixas ausente.');
 const revision=await getCaixasRevision(),start=manifest.data().revision;
 if(revisionSequence(revision)-revisionSequence(start)<128)return;
 const rows=await recoverBoxesSnapshot(manifest.data(),async i=>{
  const p=await getDocFromServer(doc(database,'_canonical_caixas_snapshots',prefix+'-p'+i));if(!p.exists())throw Error('Parte de caixas ausente.');return p.data();
 });
 const current=await recuperarMudancasCaixas(rows,start,revision);
 const {buildPartitionedSnapshot}=await import('./launchSnapshotRecovery');
 const checkpoint=buildPartitionedSnapshot(current,'boxes',revisionSequence(revision),revision);
 for(let i=0;i<checkpoint.parts.length;i++)await setDoc(doc(database,'_canonical_caixas_snapshots',checkpoint.manifest.digest+'-p'+i),checkpoint.parts[i]);
 await setDoc(doc(database,'_canonical_caixas_snapshots',checkpoint.manifest.digest),checkpoint.manifest);
 await runTransaction(database,async tx=>{
  const saved=await tx.get(pointerRef);if(!saved.exists()||saved.data().snapshot!==prefix)return;
  tx.set(pointerRef,{snapshot:checkpoint.manifest.digest});
 });
}

/**
 * Explicit, read-only audit of a Firestore collection.
 * Requires a separately established monotonic collection revision marker.
 * Without that evidence, it refuses to certify a complete snapshot.
 * Not invoked by normal startup, confirmation or SharePoint paths.
 */
export async function auditHybridFirestoreCollection(collectionName:'lancamentos'|'reinicios_produtividade'|'tempos_ociosos'){
 const db=getFirestoreDb();
 if(!db||!isFirestoreIdentityReady())throw Object.assign(Error('Identidade Firestore não autenticada para auditoria.'),{statusCode:503});
 const {auditFirestoreCollection}=await import('./hybridFirestoreAudit');
 const {assertHybridRevisionCoverage}=await import('./hybridRevisionCoverage');
 assertHybridRevisionCoverage(); // No source can claim coverage before every writer is instrumented.
 const revisionRef=doc(db,'config','hybrid_audit_revision_'+collectionName+'_v1');
 return auditFirestoreCollection({
  authenticated:()=>isFirestoreIdentityReady(),
  revision:async()=>{
   const snap=await getDocFromServer(revisionRef);
   const data=snap.exists()?snap.data():null;
   return data?.version===1&&data?.coversAllMutations===true&&data?.writerProtocol==='hybrid-transactional-v1'&&Number.isSafeInteger(data?.revision)&&data.revision>=0?String(data.revision):null;
  },
  count:async()=>{const aggregate=await getCountFromServer(collection(db,collectionName));return aggregate.data().count;},
  page:async(afterId:string|null,pageSize:number)=>{
   const base=collection(db,collectionName);
   const constraints:any[]=[orderBy(documentId()),limit(pageSize)];
   if(afterId!==null)constraints.push(startAfter(afterId));
   const result=await getDocsFromServer(query(base,...constraints));
   return result.docs.map((entry:any)=>({...entry.data(),id:entry.id}));
  }
 },{pageSize:250,maxPages:2000,maxDocuments:200000});
}
