import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const db = readFileSync(new URL('../server/db.ts', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
test('reset de seeds é proibido no modo Firestore-only', () => {
  const section = db.slice(db.indexOf('public resetToSeeds()'), db.indexOf('// --- NETWORK STORAGE', db.indexOf('public resetToSeeds()')));
  assert.match(section, /firestoreOnlyRequested\(\)/);
  assert.match(section, /FIRESTORE_ONLY_RESET_FORBIDDEN/);
});
test('bootstrap novo limpa exclusões históricas', () => {
  const section = db.slice(db.indexOf('private async initializeFreshFirestore()'), db.indexOf('private async initializeMigratedFirestore()'));
  assert.match(section, /fresh\.deleted_separadores=\[\]/);
});
test('status não afirma Redis ativo no Firestore-only', () => {
  assert.match(server, /configured: !firestoreOnlyRequested\(\)/);
  assert.match(server, /connected: !firestoreOnlyRequested\(\) && isRedisAvailable\(\)/);
});
