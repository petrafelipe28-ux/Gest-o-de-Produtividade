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
export async function loadCaixasSnapshotFromFirestore(): Promise<{ items: any[]; updatedAt?: string } | null> {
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
      return { items: allCaixas, updatedAt: meta?.updatedAt };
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

/**
 * Fallback desativado para evitar qualquer leitura massiva na coleção caixas_base.
 */
export async function carregarTodasCaixasFirestore(): Promise<any[]> {
  console.log('🔒 [Blindagem Firestore] Varredura massiva em caixas_base bloqueada permanentemente.');
  return [];
}

export async function carregarTodosSupervisoresFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const colRef = collection(db, 'supervisores');
    const snap = await getDocs(colRef);
    return snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (err) {
    console.error('🔥 [Firestore] Erro ao carregar supervisores:', err);
    return [];
  }
}

export async function carregarTodosSeparadoresFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const colRef = collection(db, 'separadores');
    const snap = await getDocs(colRef);
    return snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (err) {
    console.error('🔥 [Firestore] Erro ao carregar separadores:', err);
    return [];
  }
}

export async function carregarTodosLancamentosFirestore(maxCount: number = 2000): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const colRef = collection(db, 'lancamentos');
    let snap;
    try {
      const q = query(colRef, orderBy('data', 'desc'), limit(maxCount));
      snap = await getDocs(q);
    } catch {
      const qFallback = query(colRef, limit(maxCount));
      snap = await getDocs(qFallback);
    }
    return snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (err) {
    console.error('🔥 [Firestore] Erro ao carregar lançamentos:', err);
    return [];
  }
}

export async function carregarTodosTemposOciososFirestore(): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const colRef = collection(db, 'tempos_ociosos');
    const snap = await getDocs(colRef);
    return snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (err) {
    console.error('🔥 [Firestore] Erro ao carregar tempos ociosos:', err);
    return [];
  }
}

export async function carregarTodosTemposOperacaoFirestore(maxRecords: number = 1000): Promise<any[]> {
  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const colRef = collection(db, 'tempos_operacao');
    const q = query(colRef, limit(maxRecords));
    const snap = await getDocs(q);
    return snap.docs
      .filter(doc => !doc.id.startsWith('_'))
      .map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (err) {
    console.warn('🔥 [Firestore] Aviso ao carregar tempos de operação:', err);
    return [];
  }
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
    const result: Record<string, any[]> = {};

    // 1. Supervisores (carrega todos os cadastros oficiais)
    result['supervisores'] = await carregarTodosSupervisoresFirestore();

    // 2. Separadores (carrega todos os colaboradores oficiais)
    result['separadores'] = await carregarTodosSeparadoresFirestore();

    // 3. Tempos Ociosos
    result['tempos_ociosos'] = await carregarTodosTemposOciososFirestore();

    // 3.5 Tempos de Operação (Intervalo entre lotes bipados)
    result['tempos_operacao'] = await carregarTodosTemposOperacaoFirestore(1000);

    // 3.8 Reinícios de Produtividade (Persistência permanente de zeragens)
    result['reinicios_produtividade'] = await carregarTodosReiniciosProdutividadeFirestore(500);

    // 4. Caixas Base
    if (!options?.skipCaixasBaseIfHasLocal) {
      const snapResult = await loadCaixasSnapshotFromFirestore();
      if (snapResult && snapResult.items.length > 0) {
        const boxMap = new Map<string, any>();
        for (const item of snapResult.items) {
          if (item && item.caixa) {
            boxMap.set(String(item.caixa).trim().toUpperCase(), item);
          }
        }
        console.log(`⚡ [Firestore Sync] ${snapResult.items.length} caixas carregadas do snapshot particionado.`);

        // Filtra exclusões permanentes para impedir que caixas deletadas voltem
        try {
          const delDocRef = doc(db, '_cache_snapshots', 'deleted_caixas');
          const delSnap = await getDoc(delDocRef);
          if (delSnap.exists()) {
            const delData = delSnap.data();
            const delIds = Array.isArray(delData?.ids) ? delData.ids : [];
            let delCount = 0;
            for (const d of delIds) {
              const cleanD = String(d).trim().toUpperCase();
              if (boxMap.has(cleanD)) {
                boxMap.delete(cleanD);
                delCount++;
              }
              // Também tenta deletar pelo ID caso seja cx_...
              for (const [key, val] of boxMap.entries()) {
                if (val && (val.id === d || val.caixa?.toUpperCase() === cleanD)) {
                  boxMap.delete(key);
                  delCount++;
                }
              }
            }
            if (delCount > 0) {
              console.log(`🧹 [Firestore Sync] ${delCount} caixas deletadas expurgadas do snapshot.`);
            }
          }
        } catch (delErr) {
          console.warn('Notice checking deleted caixas in snapshot sync:', delErr);
        }

        result['caixas_base'] = Array.from(boxMap.values());
      } else {
        console.warn('⚠️ [Firestore Sync] Snapshot de caixas indisponível na nuvem. Mantendo caixas locais para evitar pico de leitura.');
        result['caixas_base'] = [];
      }
    } else {
      result['caixas_base'] = [];
    }

    // 5. Lançamentos
    result['lancamentos'] = await carregarTodosLancamentosFirestore(options?.maxLancamentos || 2000);

    console.log(`⚡ [Firestore Sincronização Concluída] Supervisores: ${result['supervisores'].length}, Separadores: ${result['separadores'].length}, Caixas: ${result['caixas_base'].length}, Lançamentos: ${result['lancamentos'].length}.`);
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
    await setDoc(docRef, cleaned, { merge: true });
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
    await deleteDoc(docRef);
    console.log(`🔥 [Firestore] Documento ${docId} excluído permanentemente de [${collectionName}]`);

    // Para coleções de cadastro (separadores, supervisores), verifica se há registros remanescentes com esse id
    if (collectionName === 'separadores' || collectionName === 'supervisores') {
      try {
        const snap = await getDocs(collection(db, collectionName));
        for (const d of snap.docs) {
          const data = d.data();
          if (d.id === docId || data.id === docId) {
            await deleteDoc(d.ref);
            console.log(`🔥 [Firestore] Documento duplicado ${d.id} removido de [${collectionName}]`);
          }
        }
      } catch {
        // ignora erro no scan secundário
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
