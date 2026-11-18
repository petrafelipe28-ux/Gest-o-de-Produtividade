import { createHash } from "node:crypto";
import {
  Bytes,
  DocumentReference,
  GeoPoint,
  Timestamp,
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  writeBatch,
} from "firebase/firestore";

// Top-level collections used by this application. Subcollections are not used.
export const backupCollections = Object.freeze([
  "supervisores",
  "separadores",
  "caixas_base",
  "lancamentos",
  "tempos_ociosos",
  "tempos_operacao",
  "produtos",
  "reinicios_produtividade",
  "config",
  "_cache_snapshots",
  "exclusoes_metricas_antigas",
  "caixas_base_changes",
  "zeragens_metricas",
  "estados_atividade",
]);
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fail = () => {
  throw new Error(
    "Backup inválido ou incompatível. Nenhum conteúdo deve ser restaurado.",
  );
};

// Encode every map/array explicitly so application fields cannot collide with type tags.
export function encodeValue(value, db) {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return ["scalar", value];
  if (typeof value === "number")
    return [
      "number",
      Object.is(value, -0)
        ? "-0"
        : Number.isFinite(value)
          ? value
          : String(value),
    ];
  if (value instanceof Timestamp)
    return ["timestamp", value.seconds, value.nanoseconds];
  if (value instanceof GeoPoint)
    return ["geopoint", value.latitude, value.longitude];
  if (value instanceof Bytes) return ["bytes", value.toBase64()];
  if (value instanceof DocumentReference) {
    if (value.firestore !== db)
      throw new Error("Referência a outro banco não suportada.");
    return ["reference", value.path];
  }
  if (Array.isArray(value))
    return ["array", value.map((v) => encodeValue(v, db))];
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return [
      "map",
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([k, v]) => [k, encodeValue(v, db)]),
    ];
  }
  throw new Error("Tipo de campo não suportado; exportação interrompida.");
}
export function decodeValue(value, db) {
  if (!Array.isArray(value)) return fail();
  const [tag, a, b] = value;
  switch (tag) {
    case "scalar":
      if (
        value.length === 2 &&
        (a === null || ["string", "boolean"].includes(typeof a))
      )
        return a;
      break;
    case "number":
      if (value.length === 2 && typeof a === "number" && Number.isFinite(a))
        return a;
      if (
        value.length === 2 &&
        ["NaN", "Infinity", "-Infinity", "-0"].includes(a)
      )
        return Number(a);
      break;
    case "timestamp":
      if (value.length === 3 && Number.isInteger(a) && Number.isInteger(b))
        return new Timestamp(a, b);
      break;
    case "geopoint":
      if (value.length === 3 && typeof a === "number" && typeof b === "number")
        return new GeoPoint(a, b);
      break;
    case "bytes":
      if (value.length === 2 && typeof a === "string")
        return Bytes.fromBase64String(a);
      break;
    case "reference":
      if (
        value.length === 2 &&
        typeof a === "string" &&
        a.split("/").length % 2 === 0
      )
        return doc(db, a);
      break;
    case "array":
      if (value.length === 2 && Array.isArray(a))
        return a.map((v) => decodeValue(v, db));
      break;
    case "map":
      if (value.length !== 2 || !Array.isArray(a)) break;
      if (
        a.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== 2 ||
            typeof row[0] !== "string",
        ) ||
        new Set(a.map((row) => row[0])).size !== a.length
      )
        break;
      return Object.fromEntries(a.map(([k, v]) => [k, decodeValue(v, db)]));
  }
  return fail();
}
export function validateBackup(backup, db) {
  if (
    !backup ||
    backup.version !== 1 ||
    backup.application !== "cd-logistica" ||
    typeof backup.project !== "string" ||
    typeof backup.database !== "string" ||
    !Number.isFinite(Date.parse(backup.createdAt)) ||
    Object.keys(backup.collections || {})
      .sort()
      .join("|") !== [...backupCollections].sort().join("|")
  )
    fail();
  const decoded = {};
  for (const name of backupCollections) {
    const group = backup.collections[name];
    if (
      !group ||
      !Array.isArray(group.documents) ||
      group.count !== group.documents.length ||
      group.sha256 !== digest(group.documents)
    )
      fail();
    const ids = new Set();
    decoded[name] = group.documents.map((row) => {
      if (
        !Array.isArray(row) ||
        row.length !== 2 ||
        typeof row[0] !== "string" ||
        !row[0] ||
        row[0].includes("/") ||
        ids.has(row[0])
      )
        fail();
      ids.add(row[0]);
      const data = decodeValue(row[1], db);
      if (!data || Array.isArray(data) || typeof data !== "object") fail();
      return [row[0], data];
    });
  }
  return decoded;
}
export async function captureBackup(db, database = "(default)") {
  // Caller MUST stop operational writes for a consistent snapshot across collections.
  const before = await Promise.all(
    backupCollections.map((name) =>
      getCountFromServer(collection(db, name)).then((s) => s.data().count),
    ),
  );
  const groups = {};
  for (const name of backupCollections) {
    const rows = [];
    let cursor;
    for (;;) {
      const page = await getDocsFromServer(
        query(
          collection(db, name),
          orderBy(documentId()),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(2000),
        ),
      );
      for (const item of page.docs)
        rows.push([item.id, encodeValue(item.data(), db)]);
      if (rows.length > before[backupCollections.indexOf(name)])
        throw new Error(
          "A coleção cresceu durante o backup. Suspenda as gravações e repita.",
        );
      if (page.size < 2000) break;
      cursor = page.docs.at(-1);
    }
    groups[name] = {
      count: rows.length,
      sha256: digest(rows),
      documents: rows,
    };
  }
  const after = await Promise.all(
    backupCollections.map((name) =>
      getCountFromServer(collection(db, name)).then((s) => s.data().count),
    ),
  );
  if (
    backupCollections.some(
      (name, i) => before[i] !== after[i] || before[i] !== groups[name].count,
    )
  )
    throw new Error(
      "Contagens mudaram. Mantenha as gravações suspensas e repita o backup.",
    );
  const backup = {
    version: 1,
    application: "cd-logistica",
    createdAt: new Date().toISOString(),
    project: db.app.options.projectId,
    database,
    collections: groups,
  };
  validateBackup(backup, db);
  return backup;
}
export async function restoreBackupToEmulator(db, backup) {
  if (
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18082" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:19099" ||
    db.app.options.projectId !== "demo-cd-validation"
  ) {
    throw new Error(
      "Restauração permitida somente no emulador local exclusivo.",
    );
  }
  const decoded = validateBackup(backup, db); // Validate ALL documents before ANY writes.
  const counts = await Promise.all(
    backupCollections.map((name) =>
      getCountFromServer(collection(db, name)).then((s) => s.data().count),
    ),
  );
  if (counts.some((count) => count !== 0))
    throw new Error("Destino não está vazio. Nada foi sobrescrito.");
  for (const name of backupCollections) {
    for (let i = 0; i < decoded[name].length; i += 400) {
      const batch = writeBatch(db);
      for (const [id, data] of decoded[name].slice(i, i + 400))
        batch.set(doc(db, name, id), data);
      await batch.commit();
    }
  }
  const restored = await captureBackup(db, backup.database);
  if (
    backupCollections.some(
      (name) =>
        restored.collections[name].sha256 !== backup.collections[name].sha256,
    )
  )
    throw new Error(
      "Verificação após restauração falhou. Não libere o destino.",
    );
  return Object.fromEntries(
    backupCollections.map((name) => [name, restored.collections[name].count]),
  );
}
