const path = require('node:path');
const root = process.env.FIREBASE_TOOLS_DIR || path.dirname(require.resolve('firebase-tools/package.json'));
const { AuthEmulator, SingleProjectMode } = require(path.join(root,'lib/emulator/auth/index.js'));
new AuthEmulator({projectId:'demo-cd-validation',host:'127.0.0.1',port:19099,singleProjectMode:SingleProjectMode.ERROR}).start().catch(() => process.exit(1));
