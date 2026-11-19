#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
base="$PWD"
: "${FIRESTORE_EMULATOR_JAR:=$base/.validation/firestore.jar}"
: "${REDIS_SERVER_BIN:=$base/.validation/redis/usr/bin/redis-server}"
: "${REDIS_LIB_PATH:=$base/.validation/redis/usr/lib/x86_64-linux-gnu}"
test -r "$FIRESTORE_EMULATOR_JAR"
test -x "$REDIS_SERVER_BIN"
test -r dist/server.cjs
if [[ -n "${FIREBASE_TOOLS_DIR:-}" ]]; then
  test -r "$FIREBASE_TOOLS_DIR/package.json"
else
  node -e 'require.resolve("firebase-tools/package.json")'
fi
mkdir -p .validation
sandbox=$(mktemp -d "$base/.validation/run.XXXXXX")
runtime="$sandbox/runtime"
mkdir -p "$runtime"
cp package.json "$runtime/package.json"
ln -s "$base/server" "$runtime/server"
ln -s "$base/dist" "$runtime/dist"
printf '%s\n' '{"projectId":"demo-cd-validation","apiKey":"demo-api-key"}' > "$runtime/firebase-applet-config.json"
export ISOLATED_VALIDATION_RUNTIME="$runtime"
# Refuse to reuse a service that was not started by this script.
node --input-type=module -e 'import net from "node:net"; for (const port of [18082,16382,18382,19099]) { const s=net.createServer(); await new Promise((ok,fail)=>{s.once("error",fail);s.listen(port,"127.0.0.1",ok)}); await new Promise(ok=>s.close(ok)); }'

export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19099
export FIRESTORE_BACKEND_EMAIL=backend@example.invalid
export FIRESTORE_BACKEND_PASSWORD=Synthetic-server-credential-only-2026
export FIRESTORE_BACKEND_UID=cd-emulator-backend
export FIRESTORE_BACKEND_PROJECT_ID=demo-cd-validation
export FIRESTORE_BACKEND_DATABASE_ID='(default)'
export FIRESTORE_EMULATOR_HOST=127.0.0.1:18082
export REDIS_URL=redis://127.0.0.1:16382
node tests/auth-emulator-local.cjs > "$sandbox/auth.log" 2>&1 &
auth_pid=$!
java -Xmx1536m -XX:ActiveProcessorCount=2 -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 18082 --project_id demo-cd-validation --single_project_mode true --single_project_mode_error true --rules security/firestore.identity.candidate.rules > "$sandbox/emulator.log" 2>&1 &
firestore_pid=$!
LD_LIBRARY_PATH="$REDIS_LIB_PATH" "$REDIS_SERVER_BIN" --bind 127.0.0.1 --port 16382 --save '' --appendonly no > "$sandbox/redis.log" 2>&1 &
redis_pid=$!
cleanup() {
  if [[ -n ${app_pid:-} ]]; then
    kill -- "-$app_pid" 2>/dev/null || kill "$app_pid" 2>/dev/null || true
    wait "$app_pid" 2>/dev/null || true
  fi
  kill "$firestore_pid" "$redis_pid" "$auth_pid" 2>/dev/null || true
}
trap cleanup EXIT
for i in $(seq 1 30); do
  if curl -fsS --max-time 1 http://127.0.0.1:18082/ >/dev/null 2>&1 && curl -sS --max-time 1 http://127.0.0.1:19099/ >/dev/null 2>&1 && grep -q 'Ready to accept' "$sandbox/redis.log"; then break; fi
  kill -0 "$firestore_pid" "$redis_pid"
  sleep 1
done
timeout 65 node tests/backend-identity.integration.mjs
timeout 180 node --import "$base/node_modules/tsx/dist/loader.mjs" -e 'process.chdir(process.env.ISOLATED_VALIDATION_RUNTIME); import("./tests/starter-seed.integration.mjs")'
isolated_start() {
  cd "$runtime"
  exec env -i PATH="$PATH" NODE_ENV=production FIRESTORE_EMULATOR_HOST="$FIRESTORE_EMULATOR_HOST" FIREBASE_AUTH_EMULATOR_HOST="$FIREBASE_AUTH_EMULATOR_HOST" FIRESTORE_BACKEND_EMAIL="$FIRESTORE_BACKEND_EMAIL" FIRESTORE_BACKEND_PASSWORD="$FIRESTORE_BACKEND_PASSWORD" FIRESTORE_BACKEND_UID="$FIRESTORE_BACKEND_UID" FIRESTORE_BACKEND_PROJECT_ID="$FIRESTORE_BACKEND_PROJECT_ID" FIRESTORE_BACKEND_DATABASE_ID="$FIRESTORE_BACKEND_DATABASE_ID" REDIS_URL="$REDIS_URL" PORT=18382 PUBLIC_APP_ORIGIN=http://127.0.0.1:18382 SESSION_SECRET=isolated-synthetic-session-secret-2026 ADMIN_MASTER_KEY=synthetic-test-only "$@" npm start
}
expect_boot_failure() {
  local reason="$1"; shift
  local rc=0
  (isolated_start timeout 35s env "$@") > "$sandbox/failure-$reason.log" 2>&1 || rc=$?
  [[ "$rc" -eq 1 ]]
  grep -Fq "\"reason\":\"$reason\"" "$sandbox/failure-$reason.log"
  if grep -q '"stage":"http_listen","result":"ok"' "$sandbox/failure-$reason.log"; then return 1; fi
  if curl -fsS --max-time 1 http://127.0.0.1:18382/api/ready >/dev/null 2>&1; then return 1; fi
  printf 'npm start rejected %s with no listener.\n' "$reason"
}
expect_boot_failure firebase_uid_mismatch FIRESTORE_BACKEND_UID=wrong-synthetic-uid
expect_boot_failure redis_unavailable REDIS_URL=
expect_boot_failure recovery_incomplete
# Cloud mode without the server key must stop before any call to Firebase.
expect_boot_failure firebase_backend_api_key_missing FIREBASE_AUTH_EMULATOR_HOST= FIRESTORE_EMULATOR_HOST= FIRESTORE_BACKEND_ALLOW_CLOUD=true FIRESTORE_BACKEND_API_KEY=

start_app() {
isolated_start setsid env RENDER=true HOST=127.0.0.2 > "$sandbox/app.log" 2>&1 &
app_pid=$!
for i in $(seq 1 30); do
  if curl -fsS --max-time 1 http://127.0.0.1:18382/api/health >/dev/null 2>&1; then break; fi
  kill -0 "$app_pid"
  sleep 1
done
grep -q '"stage":"http_listen","result":"ok","host":"0.0.0.0","port":18382' "$sandbox/app.log"
}
timeout 600 node --import "$base/node_modules/tsx/dist/loader.mjs" -e 'process.chdir(process.env.ISOLATED_VALIDATION_RUNTIME); import("./tests/isolated-recovery.integration.mjs")'
kill -TERM "$firestore_pid"
wait "$firestore_pid" || true
java -Xmx1536m -XX:ActiveProcessorCount=2 -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 18082 --project_id demo-cd-validation --single_project_mode true --single_project_mode_error true --rules security/firestore.identity.candidate.rules > "$sandbox/restore.log" 2>&1 &
firestore_pid=$!
for i in $(seq 1 25); do
  if curl -fsS --max-time 1 http://127.0.0.1:18082/ >/dev/null 2>&1; then break; fi
  kill -0 "$firestore_pid"
  sleep 1
done
VERIFY_RESTORE=1 timeout 600 node --import "$base/node_modules/tsx/dist/loader.mjs" -e 'process.chdir(process.env.ISOLATED_VALIDATION_RUNTIME); import("./tests/isolated-recovery.integration.mjs")'

# Add a synthetic broken entry in loopback Redis only. Its bytes must survive startup unchanged.
add_bad_box_journal() {
  REDIS_URL=redis://127.0.0.1:16382 node --input-type=module -e '
    import Redis from "ioredis";
    const c=new Redis(process.env.REDIS_URL);
    try { await c.hset("upstash:caixas_base:confirmed_changes:v1","BROKEN-FIXTURE",JSON.stringify({code:"BROKEN-FIXTURE",at:"2026-11-13T12:00:00Z"})); }
    finally { c.disconnect(); }
  '
}
add_bad_box_journal
start_app
grep -Fq 'Cópia legada de caixas rejeitada' "$sandbox/app.log"
node scripts/diagnosticar-diario-caixas-redis.mjs > "$sandbox/journal-counts.json"
node -e 'const assert=require("node:assert/strict");const result=require(process.argv[1]);assert.equal(result.diario.missingItem,1);assert.equal(result.invalidos,1);assert.ok(!JSON.stringify(result).includes("BROKEN-FIXTURE"))' "$sandbox/journal-counts.json"
timeout 50 node tests/isolated-browser.integration.mjs
timeout 70 node tests/isolated-scans.integration.mjs
timeout 100 node tests/isolated-queue.integration.mjs
node scripts/diagnosticar-diario-caixas-redis.mjs --compare-durable > "$sandbox/journal-final-counts.json"
node -e 'const assert=require("node:assert/strict");const result=require(process.argv[1]);assert.equal(result.invalidos,1);assert.equal(result.diario.deletions,1);assert.equal(result.comparacao.exclusoesRefletidas,1);assert.ok(!JSON.stringify(result).includes("TEST-IMPORT-JOURNAL"))' "$sandbox/journal-final-counts.json"

verify_failed_confirmation() {
  PROVIDER_DOWN="$1" timeout 35 node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const origin = 'http://127.0.0.1:18382';
const post = (path, data, cookie) => fetch(origin + path, {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(data),
  signal: AbortSignal.timeout(25_000),
});
const login = await post('/api/auth/login', { email: 'fixture-one@example.invalid', password: 'Fixture-password-2026' });
if (process.env.PROVIDER_DOWN === 'Redis') {
  assert.equal(login.status, 503);
  const ready = await fetch(origin + '/api/ready');
  assert.equal(ready.status, 503);
} else {
  assert.equal(login.status, 200);
}
const cookie = login.headers.get('set-cookie')?.split(';')[0];
const reply = await post('/api/lancamentos/batch', {
  expectedActorId: 'fixture-one', confirmacaoId: randomUUID(),
  entries: [{ caixa: '7000029999', separador_id: 'fixture-operator' }],
}, cookie);
assert.ok(reply.status >= 500, `Unexpected response ${reply.status}`);
console.log(`${process.env.PROVIDER_DOWN} stopped: confirmation refused with HTTP ${reply.status}.`);
NODE
}
kill -TERM "$firestore_pid"
wait "$firestore_pid" || true
verify_failed_confirmation Firestore
kill -TERM "$redis_pid"
wait "$redis_pid" || true
verify_failed_confirmation Redis
