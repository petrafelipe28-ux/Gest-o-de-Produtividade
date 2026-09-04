import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, getDocs, query, limit, doc, setDoc, deleteDoc, writeBatch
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

export async function syncFromFirestore(): Promise<any | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const collectionsToFetch = ['supervisores', 'separadores', 'caixas_base ', 'lancamentos', 'tempos_ociosos'];
    const result: Record<string, any[]> = {};
    let totalDocs = 0;

    for (const colName of collectionsToFetch) {
      const colRef = collection(db, colName);
 let snapshot;
      
if (colName === 'lancamentos') {
  snapshot = await getDocs(
    query(colRef, limit(50))
  );
} else if (colName === 'tempos_ociosos') {
  snapshot = await getDocs(
    query(colRef, limit(200))
  );
} else if (colName === 'caixas_base') {
  snapshot = await getDocs(
    query(colRef, limit(500))
  );
} else {
  snapshot = await getDocs(colRef);
}

    result[colName] = snapshot.docs
        .filter(doc => !doc.id.startsWith('_'))
        .map(doc => ({ id: doc.id, ...doc.data() }));
      totalDocs += snapshot.docs.length;
    }
    
    if (totalDocs > 0) {
      console.log(`🔥 Loaded ${totalDocs} documents from Firebase Firestore.`);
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
