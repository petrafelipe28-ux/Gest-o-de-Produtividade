import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore, 
  collection, 
  getDocs, 
  doc, 
  getDoc, 
  setDoc, 
  deleteDoc, 
  writeBatch, 
  query, 
  orderBy, 
  limit, 
  startAfter, 
  where,
  getCountFromServer 
} from 'firebase/firestore';
import fs from 'fs';
import path from 'path';

let dbFirestore: any = null;
let isFirebaseInitialized = false;

export function getFirestoreDb() {
  if (dbFirestore) return dbFirestore;

  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      console.log('Firebase config not found, using local storage.');
      return null;
    }

    const rawConfig = fs.readFileSync(configPath, 'utf-8');
    const config = JSON.parse(rawConfig);

    const app = getApps().length === 0 ? initializeApp(config) : getApp();
    dbFirestore = getFirestore(app, config.firestoreDatabaseId || undefined);
    isFirebaseInitialized = true;
    console.log('🔥 Firebase Firestore connected successfully on project:', config.projectId);
    return dbFirestore;
  } catch (error) {
    console.error('Error initializing Firebase Firestore:', error);
    return null;
  }
}

export interface SyncOptions {
  skipCaixasBaseIfHasLocal?: boolean;
  maxLancamentos?: number;
}

/**
 * Realiza contagem nativa de documentos usando a agregação do Firestore (Count Aggregation).
 * IMPORTANTE: Consome estritamente 1 ÚNICA leitura no Firestore, mesmo para 15.000+ documentos,
 * eliminando qualquer leitura completa desnecessária com getDocs().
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

/**
 * Retorna as estatísticas consolidadas de contagem de todas as coleções
 * consumindo exatamente 1 leitura por coleção no Firestore (Total: 6 leituras).
 */
export async function getFirestoreAggregateStats(): Promise<{
  totalCaixas: number;
  totalLancamentos: number;
  totalSeparadores: number;
  totalSupervisores: number;
  totalTemposOciosos: number;
  totalProdutos: number;
}> {
  const db = getFirestoreDb();
  if (!db) {
    return {
      totalCaixas: 0,
      totalLancamentos: 0,
      totalSeparadores: 0,
      totalSupervisores: 0,
      totalTemposOciosos: 0,
      totalProdutos: 0,
    };
  }

  try {
    const [cxSnap, lancSnap, sepSnap, supSnap, toSnap, prodSnap] = await Promise.all([
      getCountFromServer(collection(db, 'caixas_base')).catch(() => null),
      getCountFromServer(collection(db, 'lancamentos')).catch(() => null),
      getCountFromServer(collection(db, 'separadores')).catch(() => null),
      getCountFromServer(collection(db, 'supervisores')).catch(() => null),
      getCountFromServer(collection(db, 'tempos_ociosos')).catch(() => null),
      getCountFromServer(collection(db, 'produtos')).catch(() => null),
    ]);

    return {
      totalCaixas: cxSnap ? cxSnap.data().count : 0,
      totalLancamentos: lancSnap ? lancSnap.data().count : 0,
      totalSeparadores: sepSnap ? sepSnap.data().count : 0,
      totalSupervisores: supSnap ? supSnap.data().count : 0,
      totalTemposOciosos: toSnap ? toSnap.data().count : 0,
      totalProdutos: prodSnap ? prodSnap.data().count : 0,
    };
  } catch (err) {
    console.error('🔥 [Firestore Stats] Erro ao obter estatísticas agregadas:', err);
    return {
      totalCaixas: 0,
      totalLancamentos: 0,
      totalSeparadores: 0,
      totalSupervisores: 0,
      totalTemposOciosos: 0,
      totalProdutos: 0,
    };
  }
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
 * Salva snapshot compacto das caixas em documentos particionados (3.000 itens por doc).
 * Isso permite que um Cold Start no Render recupere todas as ~18.000 caixas em apenas ~6 leituras,
 * em vez de disparar 18.000 leituras individuais no Firestore.
 */
export async function saveCaixasSnapshotToFirestore(caixas: any[]): Promise<void> {
  const db = getFirestoreDb();
  if (!db || !Array.isArray(caixas) || caixas.length === 0) return;

  try {
    const CHUNK_SIZE = 1500;
    const totalParts = Math.ceil(caixas.length / CHUNK_SIZE);
    
    for (let i = 0; i < totalParts; i++) {
      const chunk = caixas.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const partDocRef = doc(db, '_cache_snapshots', `part_${i}`);
      await setDoc(partDocRef, {
        partIndex: i,
        count: chunk.length,
        items: chunk,
        updatedAt: new Date().toISOString()
      });
    }

    const metaRef = doc(db, '_cache_snapshots', '_manifest');
    await setDoc(metaRef, {
      totalItems: caixas.length,
      totalParts,
      chunkSize: CHUNK_SIZE,
      updatedAt: new Date().toISOString()
    });

    console.log(`⚡ [Firestore Snapshot] Snapshot salvo com sucesso: ${caixas.length} caixas divididas em ${totalParts} partes.`);
  } catch (err) {
    console.warn('Notice: Could not save caixas snapshot to Firestore:', err);
  }
}

/**
 * Carrega o snapshot particionado das caixas do Firestore.
 * Elimina picos de 3.000+ leituras no boot/cold start.
 */
export async function loadCaixasSnapshotFromFirestore(): Promise<any[] | null> {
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
      if (partSnap.exists()) {
        const pData = partSnap.data();
        if (Array.isArray(pData?.items)) {
          allCaixas.push(...pData.items);
        }
      }
    }

    if (allCaixas.length > 0) {
      console.log(`⚡ [Blindagem Boot] Recuperadas ${allCaixas.length} caixas do Firestore em apenas ${totalParts + 1} leituras!`);
      return allCaixas;
    }
    return null;
  } catch (err) {
    console.warn('Notice: Could not load snapshot from Firestore:', err);
    return null;
  }
}

/**
 * Carrega caixas novas ou atualizadas no Firestore após uma data de referência (Delta Sync).
 */
export async function carregarNovasCaixasFirestore(afterDate: string): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db || !afterDate) return [];

  try {
    const cxRef = collection(db, 'caixas_base');
    const q = query(cxRef, where('updatedAt', '>', afterDate), limit(2000));
    const snap = await getDocs(q);
    const newItems = snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));

    if (newItems.length > 0) {
      console.log(`🔥 [Firestore Delta Sync] Encontradas ${newItems.length} caixas novas/atualizadas no Firestore após ${afterDate}.`);
    }
    return newItems;
  } catch (err) {
    console.warn('Notice: Could not perform delta sync on caixas_base:', err);
    return [];
  }
}

/**
 * Fallback para carregar todas as caixas da coleção caixas_base caso o snapshot ainda não exista.
 * Utiliza paginação por cursor em lotes para recuperar toda a base sem perdas.
 */
export async function carregarTodasCaixasFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const cxRef = collection(db, 'caixas_base');
    let lastDoc: any = null;
    const all: any[] = [];
    const BATCH = 2000;

    while (true) {
      const q = lastDoc ? query(cxRef, startAfter(lastDoc), limit(BATCH)) : query(cxRef, limit(BATCH));
      const snap = await getDocs(q);
      if (snap.empty) break;

      for (const d of snap.docs) {
        if (!d.id.startsWith('_')) {
          all.push({ id: d.id, ...d.data() });
        }
      }
      lastDoc = snap.docs[snap.docs.length - 1];
      if (snap.size < BATCH) break;
    }

    console.log(`🔥 [Firestore Full Sync] Carregadas todas as ${all.length} caixas da coleção caixas_base.`);
    return all;
  } catch (err) {
    console.error('Erro ao listar caixas do Firestore:', err);
    return [];
  }
}

export async function syncFromFirestore(options?: SyncOptions): Promise<any | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const result: Record<string, any[]> = {};
    let totalDocs = 0;

    // 1. Supervisores (limitado a 50)
    const supRef = collection(db, 'supervisores');
    const supQ = query(supRef, limit(50));
    const supSnap = await getDocs(supQ);
    result['supervisores'] = supSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += supSnap.docs.length;

    // 2. Separadores (limitado a 50)
    const sepRef = collection(db, 'separadores');
    const sepQ = query(sepRef, limit(50));
    const sepSnap = await getDocs(sepQ);
    result['separadores'] = sepSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += sepSnap.docs.length;

    // 3. Tempos Ociosos (limitado a 50)
    const toRef = collection(db, 'tempos_ociosos');
    const toQ = query(toRef, limit(50));
    const toSnap = await getDocs(toQ);
    result['tempos_ociosos'] = toSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += toSnap.docs.length;

    // 4. Caixas Base
    // Se o sistema já possui cache local ou options.skipCaixasBaseIfHasLocal for true:
    // PULA TOTALMENTE a busca de caixas para poupar milhares de leituras!
    // Se precisar buscar, NUNCA busca sem limite: restringe estritamente a 50 itens.
    if (!options?.skipCaixasBaseIfHasLocal) {
      const cxRef = collection(db, 'caixas_base');
      const cxQ = query(cxRef, limit(50));
      const cxSnap = await getDocs(cxQ);
      result['caixas_base'] = cxSnap.docs
        .filter(doc => !doc.id.startsWith('_'))
        .map(doc => ({ id: doc.id, ...doc.data() }));
      totalDocs += cxSnap.docs.length;
    } else {
      result['caixas_base'] = [];
      console.log('⚡ [Economia Firestore] Caixas base mantidas do cache local - 0 leituras consumidas.');
    }

    // 5. Lançamentos (Usa limite estrito de no máximo 50 itens na subida)
    const maxLanc = Math.min(options?.maxLancamentos || 50, 50);
    const lancRef = collection(db, 'lancamentos');
    let lancSnap;
    try {
      const lancQ = query(lancRef, orderBy('data', 'desc'), limit(maxLanc));
      lancSnap = await getDocs(lancQ);
    } catch {
      // Fallback sem ordenação caso o índice ainda não esteja gerado
      const lancQFallback = query(lancRef, limit(maxLanc));
      lancSnap = await getDocs(lancQFallback);
    }
    result['lancamentos'] = lancSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += lancSnap.docs.length;

    console.log(`⚡ [Economia Firestore] Inicialização concluída com apenas ${totalDocs} documentos lidos no total.`);
    return result;
  } catch (error) {
    console.error('Error syncing from Firebase Firestore:', error);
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

export async function saveDocumentToFirestore(collectionName: string, docId: string, data: any) {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const docRef = doc(db, collectionName, docId);
    const { id, ...rest } = data;
    const cleaned = cleanForFirestore(rest);
    await setDoc(docRef, cleaned, { merge: true });
    console.log(`🔥 [Firestore] Saved document ${docId} to [${collectionName}]`);
  } catch (error) {
    console.error(`Error saving doc to ${collectionName}:`, error);
  }
}

export async function deleteDocumentFromFirestore(collectionName: string, docId: string): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db) return false;

  try {
    const docRef = doc(db, collectionName, docId);
    await deleteDoc(docRef);
    console.log(`🔥 [Firestore] Deleted document ${docId} from [${collectionName}]`);

    // Para coleções de cadastro (separadores, supervisores), verifica se há registros remanescentes com esse id
    if (collectionName === 'separadores' || collectionName === 'supervisores') {
      try {
        const snap = await getDocs(collection(db, collectionName));
        for (const d of snap.docs) {
          const data = d.data();
          if (d.id === docId || data.id === docId) {
            await deleteDoc(d.ref);
            console.log(`🔥 [Firestore] Cleaned up matching doc ${d.id} from [${collectionName}]`);
          }
        }
      } catch {
        // ignora erro no scan secundário
      }
    }

    return true;
  } catch (error) {
    console.error(`Error deleting doc from ${collectionName}:`, error);
    return false;
  }
}

export async function batchDeleteFromFirestore(collectionName: string, docIds: string[]) {
  const db = getFirestoreDb();
  if (!db || docIds.length === 0) return;

  try {
    const chunkSize = 400;
    for (let i = 0; i < docIds.length; i += chunkSize) {
      const chunk = docIds.slice(i, i + chunkSize);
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
  }
}

export async function batchSaveToFirestore(collectionName: string, items: { id: string; [key: string]: any }[]): Promise<number> {
  const db = getFirestoreDb();
  if (!db || items.length === 0) return 0;

  try {
    // Firestore batch limit is 500 operations
    const chunkSize = 400;
    let saved = 0;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const docRef = doc(db, collectionName, item.id);
        const { id, ...data } = item;
        const cleaned = cleanForFirestore(data);
        batch.set(docRef, cleaned, { merge: true });
      }
      await batch.commit();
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
    const config = JSON.parse(rawConfig);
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
export async function salvarProdutosLote(produtos: Array<{ codigo: string; validade: string; operador?: string }>): Promise<number> {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error('Firestore não inicializado');
  }

  const TAMANHO_LOTE = 500;
  for (let i = 0; i < produtos.length; i += TAMANHO_LOTE) {
    const pedacoLote = produtos.slice(i, i + TAMANHO_LOTE);
    const batch = writeBatch(db);
    const colRef = collection(db, 'produtos');

    pedacoLote.forEach(item => {
      const docRef = doc(colRef);
      batch.set(docRef, {
        codigo: item.codigo,
        validade: item.validade,
        operador: item.operador || 'Sistema',
        criadoEm: new Date().toISOString()
      });
    });

    await batch.commit();
  }

  console.log(`🔥 [Firestore] Processado lote de ${produtos.length} produtos no Firestore.`);
  return produtos.length;
}

// -------------------------------------------------------------
// FIRESTORE: Rota 3 - Listagem ordenada por validade com limite
// -------------------------------------------------------------
export async function listarProdutos(limite: number = 50): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) {
    return [];
  }

  try {
    const limiteSeguro = Math.min(Math.max(1, limite || 50), 50);
    const colRef = collection(db, 'produtos');
    const q = query(colRef, orderBy('validade', 'asc'), limit(limiteSeguro));
    const snapshot = await getDocs(q);

    return snapshot.docs.map(docSnap => ({
      id: docSnap.id,
      ...docSnap.data()
    }));
  } catch (err) {
    console.error('Erro ao consultar produtos no Firestore:', err);
    return [];
  }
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
    
    // Consulta base na coleção caixas_base limitada estritamente a 50 itens
    let q = query(colRef, limit(limiteSeguro));

    // Se ultimoId for informado, busca o snapshot do documento para startAfter
    if (ultimoId) {
      const docRef = doc(db, collectionName, ultimoId);
      const ultimoDocSnap = await getDoc(docRef);
      if (ultimoDocSnap.exists()) {
        q = query(colRef, startAfter(ultimoDocSnap), limit(limiteSeguro));
      }
    }

    const snapshot = await getDocs(q);
    const caixas = snapshot.docs
      .filter(docSnap => !docSnap.id.startsWith('_meta'))
      .map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

    const ultimoDocRetornado = snapshot.docs[snapshot.docs.length - 1];
    const novoUltimoId = ultimoDocRetornado ? ultimoDocRetornado.id : null;
    const temMais = caixas.length === limiteSeguro;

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

