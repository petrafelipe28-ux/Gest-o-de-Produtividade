// Read-only Redis ACL setup/verification. Never opens with default credentials
// or logs passwords. Production setup requires explicit maintenance flags.
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

export const MIGRATION_ACL_USER = 'migracao_ro';
export const MIGRATION_READ_COMMANDS = [
  'get', 'type', 'hscan', 'hlen', 'hmget', 'ping'
];
export const MIGRATION_KEY_PATTERNS = [
  '~upstash:*', '~base:*', '~caixas:*', '~cd:*', '~sharepoint:*', '~operador:*', '~metricas:*'
];
export const MIGRATION_CAPTURE_STRINGS = [
  'upstash:supervisores', 'upstash:separadores', 'upstash:tempos_ociosos',
  'upstash:tempos_operacao', 'upstash:config_tempos_operacao',
  'upstash:reinicios_produtividade', 'metricas:reinicios', 'upstash:metricas_controle',
  'upstash:last_sync', 'upstash:lancamentos:dirty:v1', 'upstash:lancamentos:months:v1',
  'upstash:lancamentos', 'upstash:caixas_base', 'upstash:caixas_base:backup_latest',
  'caixas:importacao:pendentes:20261203'
];
export const MIGRATION_CAPTURE_HASHES = [
  'base:caixas:v2', 'base:caixas:redis_primary:v1',
  'upstash:caixas_base:confirmed_changes:v1', 'upstash:lancamentos:contingencia:v1',
  'upstash:recovery:unconfirmed-scans:v1', 'cd:produtividade:intervalos-excluidos:v1',
  'sharepoint:pedidos:outbox:v1', 'sharepoint:pedidos:ack:v1'
];

export function isRedisNopermError(error) {
  const code = String(error?.code || '').toUpperCase();
  if (code === 'NOPERM') return true;
  const message = String(error?.message || '');
  return /(^|[\s:])NOPERM(?:[\s]|$)/i.test(message);
}

export async function assertMigrationSetDenied(client, probeKey) {
  if (typeof probeKey !== 'string' || !isAuthorizedMigrationKey(probeKey)) throw Error('migration_acl_probe_key_out_of_scope');
  try {
    await client.set(probeKey, 'synthetic');
  } catch (error) {
    if (isRedisNopermError(error)) return { status: 'noperm', probeKey };
    throw Error('migration_acl_noperm_test_error');
  }
  throw Error('migration_acl_set_was_allowed');
}

export function buildKnownCaptureKeys(monthManifestRaw, operatorIds = []) {
  const keys = new Set([...MIGRATION_CAPTURE_STRINGS, ...MIGRATION_CAPTURE_HASHES]);
  if (typeof monthManifestRaw === 'string') {
    const manifest = JSON.parse(monthManifestRaw);
    if (manifest?.version !== 1 || !Array.isArray(manifest.parts)) throw Error('migration_manifest_invalid');
    for (const part of manifest.parts) {
      if (typeof part.key !== 'string' || !/^upstash:lancamentos:month:(?:\d{4}-\d{2}|sem-data):[a-f0-9]{64}$/.test(part.key)) throw Error('migration_partition_key_invalid');
      keys.add(part.key);
    }
  }
  if (Array.isArray(operatorIds)) {
    for (const id of operatorIds) {
      if (typeof id !== 'string' || !/^[-A-Za-z0-9_]{1,150}$/.test(id)) throw Error('migration_operator_id_invalid');
      keys.add('operador:estado_atividade:' + id);
      keys.add('operador:last_bip:' + id);
    }
  }
  for (const key of keys) if (!isExplicitCaptureKey(key)) throw Error('migration_capture_key_out_of_scope');
  return [...keys].sort();
}

export function isAuthorizedMigrationKey(key) {
  if (typeof key !== 'string' || !key) return false;
  return [
    'upstash:', 'base:', 'caixas:', 'cd:', 'sharepoint:', 'operador:', 'metricas:'
  ].some(prefix => key.startsWith(prefix));
}

export function isExplicitCaptureKey(key) {
  return typeof key === 'string' && (
    MIGRATION_CAPTURE_STRINGS.includes(key) || MIGRATION_CAPTURE_HASHES.includes(key)
    || /^upstash:lancamentos:month:(?:\d{4}-\d{2}|sem-data):[a-f0-9]{64}$/.test(key)
    || /^operador:(?:estado_atividade|last_bip):[-A-Za-z0-9_]{1,150}$/.test(key)
  );
}

export function migrationScanProbeKey(uuid = randomUUID()) {
  if (typeof uuid !== 'string' || !uuid || uuid.includes(':') || uuid.length > 128) return 'cd:_migration_acl_probe_invalid';
  return 'cd:_migration_acl_probe_' + uuid;
}

export function buildMigrationAclArgs(password) {
  if (typeof password !== 'string' || password.length < 24) throw Error('migration_acl_password_required');
  return [
    'SETUSER', MIGRATION_ACL_USER, 'reset', 'on', '>' + password,
    'resetkeys', '-@all', ...MIGRATION_KEY_PATTERNS,
    ...MIGRATION_READ_COMMANDS.map(command => '+' + command)
  ];
}

function envFlag(value) { return typeof value === 'string' && ['true', '1', 'yes', 'on'].includes(value.trim().toLowerCase()); }
function safeError(error) {
  const message = String(error?.message || '');
  if (/NOPERM|WRONGPASS|NOAUTH|ACL|NOPROTO|noauth|noperm/i.test(message)) return 'redis_acl_error';
  return 'redis_connection_error';
}
function connection(env) {
  const host = env.CD_MIGRATION_REDIS_HOST?.trim();
  const port = Number(env.CD_MIGRATION_REDIS_PORT || '6379');
  if (!host || !/^[A-Za-z0-9.-]+$/.test(host) || !Number.isSafeInteger(port) || port < 1 || port > 65535) throw Error('redis_connection_config_required');
  const tls = env.CD_MIGRATION_REDIS_TLS === 'true';
  return { host, port, username: env.CD_MIGRATION_REDIS_ADMIN_USERNAME?.trim(), password: env.CD_MIGRATION_REDIS_ADMIN_PASSWORD, tls: tls ? { rejectUnauthorized: true } : undefined };
}

async function setup(env) {
  if (!envFlag(env.CD_MIGRATION_CAPTURE_AUTHORIZED) || env.CD_MIGRATION_PAUSED !== 'yes' || env.CD_MIGRATION_MAINTENANCE !== 'true') {
    throw Error('migration_pause_required');
  }
  const password = env.CD_MIGRATION_REDIS_MIGRATION_PASSWORD;
  if (typeof password !== 'string' || password.length < 24) throw Error('migration_acl_password_required');
  const options = connection(env);
  // Upstash requires ACL GENTOKEN-generated credentials; the generic Redis
  // setup below must never be used against it until a provider workflow is validated.
  if (options.host.toLowerCase().endsWith('.upstash.io')) throw Error('upstash_acl_setup_not_validated');
  if (!options.username || options.username === MIGRATION_ACL_USER || !options.password) throw Error('admin_acl_credentials_required');
  const redis = new Redis({ ...options, maxRetriesPerRequest: 1, connectTimeout: 10000, lazyConnect: true });
  try {
    await redis.connect();
    await redis.call('ACL', 'SETUSER', ...buildMigrationAclArgs(password).slice(1));
    const acl = await redis.call('ACL', 'GETUSER', MIGRATION_ACL_USER);
    let saved = true; try { await redis.call('ACL', 'SAVE'); } catch { saved = false; }
    console.log(JSON.stringify({ status: 'migration_acl_configured', user: MIGRATION_ACL_USER, aclReadBack: Array.isArray(acl), aclSave: saved, payloadsLogged: false }));
  } finally { await redis.quit().catch(() => redis.disconnect()); }
}

async function validate(env) {
  if (env.CD_MIGRATION_PAUSED !== 'yes') throw Error('migration_pause_required');
  const host = env.CD_MIGRATION_REDIS_HOST?.trim();
  const port = Number(env.CD_MIGRATION_REDIS_PORT || '6379');
  if (!host || !/^[A-Za-z0-9.-]+$/.test(host) || !Number.isSafeInteger(port) || port < 1 || port > 65535) throw Error('redis_connection_config_required');
  const password = env.CD_MIGRATION_REDIS_MIGRATION_PASSWORD;
  if (!password || password.length < 24) throw Error('migration_acl_password_required');
  const tls = env.CD_MIGRATION_REDIS_TLS === 'true';
  const redis = new Redis({ host, port, username: MIGRATION_ACL_USER, password, tls: tls ? { rejectUnauthorized: true } : undefined, maxRetriesPerRequest: 1, connectTimeout: 10000, lazyConnect: true });
  try {
    await redis.connect();
    await redis.ping();
    for (const key of buildKnownCaptureKeys()) if (typeof key !== 'string' || !isAuthorizedMigrationKey(key)) throw Error('migration_capture_allowlist_invalid');
    const probe = migrationScanProbeKey(randomUUID());
    await assertMigrationSetDenied(redis, probe);
    let acl = 'noperm';
    try { await redis.call('ACL', 'GETUSER', MIGRATION_ACL_USER); acl = 'unexpectedly_allowed'; }
    catch (error) { if (safeError(error) === 'redis_acl_error') acl = 'noperm'; else throw error; }
    if (acl !== 'noperm') throw Error('migration_acl_mutability_or_admin_detected');
    console.log(JSON.stringify({ status: 'migration_acl_validation_pass', user: MIGRATION_ACL_USER, ping: true, globalScan: false, explicitKeys: true, writeTest: 'noperm', adminAclTest: 'noperm', payloadsLogged: false }));
  } finally { await redis.quit().catch(() => redis.disconnect()); }
}

async function main() {
  const mode = process.argv.includes('--setup') ? 'setup' : process.argv.includes('--validate') ? 'validate' : null;
  if (!mode) throw Error('mode_required');
  if (mode === 'setup') await setup(process.env); else await validate(process.env);
}
if (process.argv[1]?.endsWith('cd-migration-redis-acl.mjs')) {
  main().catch(error => { console.error(safeError(error)); process.exitCode = 1; });
}
