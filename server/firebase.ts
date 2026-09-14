import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc, setDoc, deleteDoc, writeBatch, query, orderBy, limit, startAfter } from 'firebase/firestore';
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

export async function syncFromFirestore(options?: SyncOptions): Promise<any | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const result: Record<string, any[]> = {};
    let totalDocs = 0;

    // 1. Supervisores (poucos documentos: ~2 a 10)
    const supRef = collection(db, 'supervisores');
    const supSnap = await getDocs(supRef);
    result['supervisores'] = supSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += supSnap.docs.length;

    // 2. Separadores (poucos documentos: ~20 a 30)
    const sepRef = collection(db, 'separadores');
    const sepSnap = await getDocs(sepRef);
    result['separadores'] = sepSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += sepSnap.docs.length;

    // 3. Tempos Ociosos (poucos documentos)
    const toRef = collection(db, 'tempos_ociosos');
    const toSnap = await getDocs(toRef);
    result['tempos_ociosos'] = toSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += toSnap.docs.length;

    // 4. Caixas Base
    // Sincroniza todas as caixas salvas no Firestore para não perder novos registros
    const cxRef = collection(db, 'caixas_base');
    const cxSnap = await getDocs(cxRef);
    result['caixas_base'] = cxSnap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
    totalDocs += cxSnap.docs.length;

    // 5. Lançamentos (Usa limite se já temos histórico local)
    if (options?.maxLancamentos && options.maxLancamentos > 0) {
      const lancRef = collection(db, 'lancamentos');
      const lancQ = query(lancRef, orderBy('data', 'desc'), limit(options.maxLancamentos));
      const lancSnap = await getDocs(lancQ);
      result['lancamentos'] = lancSnap.docs
        .filter(doc => !doc.id.startsWith('_'))
        .map(doc => ({ id: doc.id, ...doc.data() }));
      totalDocs += lancSnap.docs.length;
      console.log(`⚡ [Economia Firestore] Carregados apenas os ${lancSnap.docs.length} lançamentos mais recentes.`);
    } else {
      const lancRef = collection(db, 'lancamentos');
      const lancSnap = await getDocs(lancRef);
      result['lancamentos'] = lancSnap.docs
        .filter(doc => !doc.id.startsWith('_'))
        .map(doc => ({ id: doc.id, ...doc.data() }));
      totalDocs += lancSnap.docs.length;
    }

    if (totalDocs > 0) {
      console.log(`🔥 [Firestore] Sincronização concluída com ${totalDocs} leituras otimizadas.`);
      return result;
    }
    return null;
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

export async function deleteDocumentFromFirestore(collectionName: string, docId: string) {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const docRef = doc(db, collectionName, docId);
    await deleteDoc(docRef);
    console.log(`🔥 [Firestore] Deleted document ${docId} from [${collectionName}]`);
  } catch (error) {
    console.error(`Error deleting doc from ${collectionName}:`, error);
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

export async function batchSaveToFirestore(collectionName: string, items: { id: string; [key: string]: any }[]) {
  const db = getFirestoreDb();
  if (!db || items.length === 0) return;

  try {
    // Firestore batch limit is 500 operations
    const chunkSize = 400;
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
    }
    console.log(`🔥 Synced ${items.length} items to Firestore collection [${collectionName}].`);
  } catch (error) {
    console.error(`Error in batch saving to Firestore ${collectionName}:`, error);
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
    const colRef = collection(db, 'produtos');
    const q = query(colRef, orderBy('validade', 'asc'), limit(limite));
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
    // 1. Tenta buscar da coleção 'caixas' (ou 'caixas_base' se 'caixas' não existir)
    let collectionName = 'caixas';
    const colRef = collection(db, collectionName);
    
    // Consulta base ordenada por validade e limitada estritamente a 50 itens
    let q = query(colRef, orderBy('validade', 'asc'), limit(limite));

    // Se ultimoId for informado, busca o snapshot do documento para startAfter
    if (ultimoId) {
      const docRef = doc(db, collectionName, ultimoId);
      const ultimoDocSnap = await getDoc(docRef);
      if (ultimoDocSnap.exists()) {
        q = query(colRef, orderBy('validade', 'asc'), startAfter(ultimoDocSnap), limit(limite));
      }
    }

    const snapshot = await getDocs(q);
    const caixas = snapshot.docs.map(docSnap => ({
      id: docSnap.id,
      ...docSnap.data()
    }));

    const ultimoDocRetornado = snapshot.docs[snapshot.docs.length - 1];
    const novoUltimoId = ultimoDocRetornado ? ultimoDocRetornado.id : null;
    const temMais = caixas.length === limite;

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

