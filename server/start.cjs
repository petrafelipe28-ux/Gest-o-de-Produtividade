// Print before loading application modules, so the runtime and app boot can be distinguished.
const { writeSync } = require('node:fs');
const commit = process.env.RENDER_GIT_COMMIT;
writeSync(1, JSON.stringify({event:'startup',stage:'module_load',result:'start',node:process.version,
  commit: /^[a-f0-9]{40}$/.test(commit || '') ? commit : undefined}) + '\n');
function loadFailure(error) {
  return error && ['MODULE_NOT_FOUND', 'ERR_REQUIRE_ESM', 'ERR_MODULE_NOT_FOUND'].includes(error.code)
    ? error.code : 'INITIALIZATION_ERROR';
}
function bootLog(event) {
  writeSync(event.result === 'failed' ? 2 : 1, JSON.stringify({ event: 'startup', ...event }) + '\n');
}
bootLog({ stage: 'firebase_identity', step: 'auth_sdk_load', result: 'start' });
try {
  // Use the same CommonJS entry as the bundled server; don't mix SDK instances.
  require('firebase/auth');
  bootLog({ stage: 'firebase_identity', step: 'auth_sdk_load', result: 'ok' });
} catch (error) {
  bootLog({ stage: 'firebase_identity', step: 'auth_sdk_load', result: 'failed', reason: loadFailure(error) });
  process.exit(1);
}
try {
  require('../dist/server.cjs');
} catch (error) {
  bootLog({ stage: 'module_load', result: 'failed', code: loadFailure(error) });
  process.exit(1);
}
