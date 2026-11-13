import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const required = ['FIREBASE_PROJECT_ID', 'GOOGLE_APPLICATION_CREDENTIALS', 'REDIS_URL', 'CD_PRODUCTION_REDIS_HOST', 'PUBLIC_APP_ORIGIN', 'SESSION_SECRET', 'ADMIN_MASTER_KEY'];

export async function configureHomologation(env) {
  if (required.some(name => !env[name]?.trim())) throw new Error('Configuração de homologação incompleta.');
  if (env.FIRESTORE_EMULATOR_HOST || env.DATASTORE_EMULATOR_HOST) throw new Error('Use um projeto Firebase de homologação no Render.');
  if (env.SESSION_SECRET.length < 32) throw new Error('Segredo de sessão insuficiente.');
  const appOrigin = new URL(env.PUBLIC_APP_ORIGIN);
  if (appOrigin.protocol !== 'https:' || appOrigin.origin !== env.PUBLIC_APP_ORIGIN ||
      appOrigin.hostname === 'gestao-produtividade-cd.onrender.com') {
    throw new Error('Informe apenas a origem HTTPS do serviço isolado.');
  }
  const previous = JSON.parse(await readFile(path.join(root, 'firebase-applet-config.json'), 'utf8'));
  if (!previous.projectId || previous.projectId === env.FIREBASE_PROJECT_ID) {
    throw new Error('O projeto Firebase precisa ser distinto do projeto do repositório.');
  }
  const adc = JSON.parse(await readFile(env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  if (adc.type !== 'service_account' || adc.project_id !== env.FIREBASE_PROJECT_ID) {
    throw new Error('O arquivo Admin precisa pertencer ao projeto de homologação.');
  }
  const redis = new URL(env.REDIS_URL);
  if (redis.protocol !== 'rediss:' || !redis.password ||
      redis.hostname === env.CD_PRODUCTION_REDIS_HOST.trim().toLowerCase()) {
    throw new Error('Configure Redis de homologação com TLS e host distinto da produção.');
  }
  // Set all startup options before loading modules that instantiate cloud clients.
  env.NODE_ENV = 'production';
  env.CAIXAS_ALLOW_UNVERIFIED_CACHE = 'false';
  env.DOTENV_CONFIG_PATH = '/dev/null';
  env.CD_DATA_DIR = await mkdtemp(path.join(env.TMPDIR || tmpdir(), 'cd-homologacao-'));
  env.NETWORK_DB_PATH = path.join(env.CD_DATA_DIR, 'exportacao-local.json');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await configureHomologation(process.env);
    await import('../dist/server.cjs');
  } catch {
    console.error('Inicialização bloqueada: confira as configurações exclusivas de homologação.');
    process.exitCode = 1;
  }
}
