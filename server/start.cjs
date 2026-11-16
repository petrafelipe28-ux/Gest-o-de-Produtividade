// Print before loading application modules, so the runtime and app boot can be distinguished.
const { writeSync } = require('node:fs');
const commit = process.env.RENDER_GIT_COMMIT;
writeSync(1, JSON.stringify({event:'startup',stage:'module_load',result:'start',node:process.version,
  commit: /^[a-f0-9]{40}$/.test(commit || '') ? commit : undefined}) + '\n');
try {
  require('../dist/server.cjs');
} catch (error) {
  const code = error && ['MODULE_NOT_FOUND', 'ERR_REQUIRE_ESM', 'ERR_MODULE_NOT_FOUND'].includes(error.code)
    ? error.code : 'INITIALIZATION_ERROR';
  writeSync(2, JSON.stringify({event:'startup',stage:'module_load',result:'failed',code}) + '\n');
  process.exit(1);
}
