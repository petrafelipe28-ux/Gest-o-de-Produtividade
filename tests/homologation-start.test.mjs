import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { configureHomologation } from '../scripts/start-homologation.mjs';

test('homologation rejects live endpoints and starts with an empty data directory', async t => {
  const tmp = await mkdtemp(path.join(process.cwd(), 'tests', '.cd-fixture-'));
  t.after(() => rm(tmp, { recursive:true, force:true }));
  const creds = path.join(tmp, 'fixture.json');
  await writeFile(creds, JSON.stringify({ type:'service_account', project_id:'demo-staging-fixture' }));
  const environment = {
    FIREBASE_PROJECT_ID:'demo-staging-fixture', GOOGLE_APPLICATION_CREDENTIALS:creds,
    PUBLIC_APP_ORIGIN:'https://isolated.example.invalid', SESSION_SECRET:'synthetic-secret-for-test-with-32-chars',
    ADMIN_MASTER_KEY:'test', REDIS_URL:'rediss://default:fixture@isolated.example.invalid:6379',
    CD_PRODUCTION_REDIS_HOST:'live.example.invalid', CD_DATA_DIR:tmp, TMPDIR:tmp
  };
  const productionProject = JSON.parse(await readFile(new URL('../firebase-applet-config.json', import.meta.url))).projectId;
  await assert.rejects(configureHomologation({...environment, FIREBASE_PROJECT_ID:productionProject}), /distinto/);
  await assert.rejects(configureHomologation({...environment, REDIS_URL:'rediss://default:fixture@live.example.invalid:6379'}), /distinto/);
  await assert.rejects(configureHomologation({...environment, FIREBASE_PROJECT_ID:'demo-wrong-fixture'}), /arquivo Admin/);
  await assert.rejects(configureHomologation({...environment, PUBLIC_APP_ORIGIN:'https://gestao-produtividade-cd.onrender.com'}), /origem/);
  await assert.rejects(configureHomologation({...environment, REDIS_URL:''}), /incompleta/);
  await configureHomologation(environment);
  t.after(() => rm(environment.CD_DATA_DIR, { recursive:true, force:true }));
  assert.notEqual(environment.CD_DATA_DIR, tmp);
  assert.deepEqual(await readdir(environment.CD_DATA_DIR), []);
  assert.equal(environment.DOTENV_CONFIG_PATH, '/dev/null');
  assert.equal(environment.CAIXAS_ALLOW_UNVERIFIED_CACHE, 'false');
});
