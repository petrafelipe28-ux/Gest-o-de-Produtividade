import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

test('webhook remains private, configuration survives blank input, errors omit upstream response', async () => {
  const old = process.cwd();
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setInterval;
  const temp = await mkdtemp(join(old, '.cd-sharepoint-'));
  try {
    const bundle = await build({ entryPoints: ['server/sharepoint.ts'], bundle: true, platform:'node', format:'esm', write:false,plugins:[{name:'isolated-outbox',setup(b){b.onLoad({filter:/server[\\/]sharepointOutbox\.ts$/},()=>({contents:'export const sharePointOutbox={};',loader:'js'}));}}] });
    process.chdir(temp);
    globalThis.setInterval = () => 0;
    const {sharePointService: service} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
    const webhook = 'https://synthetic.logic.azure.com/example?sig=fixture-secret';
    service.updateConfig({webhookUrl:webhook});
    const config = service.updateConfig({webhookUrl:'', enabled:false});
    assert.equal(config.webhookConfigured,true);
    assert.equal(config.webhookUrl,'');
    let calls = 0;
    globalThis.fetch = async (url,options) => {
      calls++;
      assert.equal(url,webhook);
      assert.equal(options.redirect,'error');
      return new Response('private upstream body', {status:502});
    };
    assert.equal((await service.testConnection('https://synthetic.example.invalid/')).success,false);
    assert.equal(calls,0);
    const result = await service.testConnection();
    assert.equal(calls,1);
    assert.equal(result.success,false);
    assert.doesNotMatch(JSON.stringify({result,config:service.getConfig()}),/fixture-secret|private upstream body/);
  } finally {
    process.chdir(old);
    globalThis.fetch = originalFetch;
    globalThis.setInterval = originalTimer;
    await rm(temp,{recursive:true,force:true});
  }
});

