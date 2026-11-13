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
mkdir -p .validation
sandbox=$(mktemp -d "$base/.validation/run.XXXXXX")
runtime="$sandbox/runtime"
mkdir -p "$runtime"
printf '%s\n' '{"projectId":"demo-cd-validation"}' > "$runtime/firebase-applet-config.json"
export ISOLATED_VALIDATION_RUNTIME="$runtime"
# Refuse to reuse a service that was not started by this script.
node --input-type=module -e 'import net from "node:net"; for (const port of [18082,16382,18382]) { const s=net.createServer(); await new Promise((ok,fail)=>{s.once("error",fail);s.listen(port,"127.0.0.1",ok)}); await new Promise(ok=>s.close(ok)); }'

export FIRESTORE_EMULATOR_HOST=127.0.0.1:18082
export REDIS_URL=redis://127.0.0.1:16382
export HOME="$runtime"
java -Xmx512m -XX:ActiveProcessorCount=2 -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 18082 --project_id demo-cd-validation --single_project_mode true --single_project_mode_error true --rules security/firestore.rules.candidate > "$sandbox/emulator.log" 2>&1 &
firestore_pid=$!
LD_LIBRARY_PATH="$REDIS_LIB_PATH" "$REDIS_SERVER_BIN" --bind 127.0.0.1 --port 16382 --save '' --appendonly no > "$sandbox/redis.log" 2>&1 &
redis_pid=$!
trap 'kill "$firestore_pid" "$redis_pid" ${app_pid:-} 2>/dev/null || true' EXIT
for i in $(seq 1 30); do
  if curl -fsS --max-time 1 http://127.0.0.1:18082/ >/dev/null 2>&1 && grep -q 'Ready to accept' "$sandbox/redis.log"; then break; fi
  kill -0 "$firestore_pid" "$redis_pid"
  sleep 1
done
timeout 65 node --import "$base/node_modules/tsx/dist/loader.mjs" -e 'process.chdir(process.env.ISOLATED_VALIDATION_RUNTIME); import("./tests/isolated-firestore.integration.mjs")'
start_app() {
ln -sfn "$base/dist" "$runtime/dist"
(
  cd "$runtime"
  exec env -i PATH="$PATH" NODE_ENV=production FIRESTORE_EMULATOR_HOST="$FIRESTORE_EMULATOR_HOST" REDIS_URL="$REDIS_URL" PORT=18382 HOST=127.0.0.1 PUBLIC_APP_ORIGIN=http://127.0.0.1:18382 SESSION_SECRET=isolated-synthetic-session-secret-2026 ADMIN_MASTER_KEY=synthetic-test-only node dist/server.cjs
) > "$sandbox/app.log" 2>&1 &
app_pid=$!
for i in $(seq 1 30); do
  if curl -fsS --max-time 1 http://127.0.0.1:18382/api/health >/dev/null 2>&1; then break; fi
  kill -0 "$app_pid"
  sleep 1
done
}
start_app
timeout 50 node tests/isolated-browser.integration.mjs
timeout 65 node --import "$base/node_modules/tsx/dist/loader.mjs" -e 'process.chdir(process.env.ISOLATED_VALIDATION_RUNTIME); import("./tests/isolated-recovery.integration.mjs")'
kill -TERM "$firestore_pid"
wait "$firestore_pid" || true
java -Xmx512m -XX:ActiveProcessorCount=2 -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 18082 --project_id demo-cd-validation --single_project_mode true --single_project_mode_error true --rules security/firestore.rules.candidate > "$sandbox/restore.log" 2>&1 &
firestore_pid=$!
for i in $(seq 1 25); do
  if curl -fsS --max-time 1 http://127.0.0.1:18082/ >/dev/null 2>&1; then break; fi
  kill -0 "$firestore_pid"
  sleep 1
done
VERIFY_RESTORE=1 timeout 65 node --import "$base/node_modules/tsx/dist/loader.mjs" -e 'process.chdir(process.env.ISOLATED_VALIDATION_RUNTIME); import("./tests/isolated-recovery.integration.mjs")'


kill -TERM "$app_pid"
wait "$app_pid" || true
start_app
timeout 70 node tests/isolated-scans.integration.mjs
