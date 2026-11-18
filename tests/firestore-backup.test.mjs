import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Timestamp, GeoPoint, Bytes } from "firebase/firestore";
import {
  encodeValue,
  decodeValue,
  validateBackup,
  backupCollections,
  restoreBackupToEmulator,
} from "../scripts/firestore-backup.mjs";
const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const fixture = () => ({
  version: 1,
  application: "cd-logistica",
  createdAt: "2026-11-18T12:00:00Z",
  project: "synthetic",
  database: "(default)",
  collections: Object.fromEntries(
    backupCollections.map((name) => [
      name,
      { count: 0, sha256: hash([]), documents: [] },
    ]),
  ),
});
test("Firestore value codec preserves precision, bytes, maps, type-like keys and special numbers", () => {
  const value = {
    timestamp: new Timestamp(10, 123456789),
    point: new GeoPoint(-23, -46),
    bytes: Bytes.fromUint8Array(new Uint8Array([0, 255])),
    map: { type: "timestamp", __test: 1 },
    list: [null, true, "synthetic", NaN, Infinity, -Infinity, -0],
  };
  const restored = decodeValue(
    JSON.parse(JSON.stringify(encodeValue(value))),
    undefined,
  );
  assert.deepEqual(restored, value);
  assert.throws(() => encodeValue(new Date()), /não suportado/);
  assert.throws(() => decodeValue(["unsupported", "x"]));
});
test("manifest requires all operational collections and rejects tampering, missing collections and duplicate IDs before writes", () => {
  const backup = fixture();
  assert.equal(Object.keys(validateBackup(backup)).length, 14);
  const row = ["one", encodeValue({ synthetic: true })];
  backup.collections.config = {
    count: 1,
    sha256: hash([row]),
    documents: [row],
  };
  validateBackup(backup);
  backup.collections.config.documents[0][1] = encodeValue({ tampered: true });
  assert.throws(() => validateBackup(backup));
  backup.collections.config = {
    count: 2,
    sha256: hash([row, row]),
    documents: [row, row],
  };
  assert.throws(() => validateBackup(backup));
  delete backup.collections.caixas_base;
  assert.throws(() => validateBackup(backup));
});
test("restore refuses a cloud target before any read or write", async () => {
  await assert.rejects(
    restoreBackupToEmulator(
      { app: { options: { projectId: "production" } } },
      fixture(),
    ),
    /somente no emulador/,
  );
});
