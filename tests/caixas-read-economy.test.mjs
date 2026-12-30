import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {build} from 'esbuild';
const s=readFileSync('server/db.ts','utf8');
const cut=(a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert.ok(start>=0&&end>start,a);return s.slice(start,end)};
const lookup=cut('  private caixaLookupInFlight=','  private async findCaixaByCodeRemote(');
const reload=cut('  private async reloadCaixasSnapshot(','  public hasRecoveredOperationalData()');
const code=`const firebasePrimaryTarget=()=>false;let getCaixasRevision, getDurableCaixasMetadata, loadDurableCaixasFromUpstash, carregarSnapshotCaixas;const recordDbUsage=()=>{};
 export function configure(f){({getCaixasRevision,getDurableCaixasMetadata,loadDurableCaixasFromUpstash,carregarSnapshotCaixas}=f)}
 export class Fixture{
  data={caixas_base:[{id:'a',caixa:'A'}]};caixasCloudRevision='1:old';caixasReloadPromise=null;caixasBaseStatus={ready:true,validated:true};caixasCacheRevision=0;cloudCaixasTotal=1;caixasSnapshotProof={rows:this.data.caixas_base,revision:'1:old',auditedAt:Date.now()};
  ensureCaixasAtualizadas=async()=>{};findCaixaByCodeSync=()=>undefined;getCaixasBaseCacheVersion=()=>String(this.caixasCacheRevision);remote=async()=>undefined;findCaixaByCodeRemote=(key)=>this.remote(key);
  ${lookup}
  ${reload}
 }`;
const compiled=await build({stdin:{contents:code,loader:'ts'},format:'esm',write:false});const {Fixture,configure}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
test('revisão estável e contagem comprovada dispensam transferência integral; revisão divergente exige recuperação',async()=>{
 const f=new Fixture();let scans=0,reads=0,revision='1:old';
 configure({getCaixasRevision:async()=>{reads++;return revision},getDurableCaixasMetadata:async()=>({revision,count:1}),loadDurableCaixasFromUpstash:async()=>{throw Error('unexpected durable scan')},carregarSnapshotCaixas:async()=>{scans++;return {revision,items:[{id:'a',caixa:'A',pedido:'new'}]}}});
 await f.reloadCaixasSnapshot(true);assert.equal(reads,1);assert.equal(scans,0);
 revision='2:new';await f.reloadCaixasSnapshot(true);assert.equal(scans,1);assert.equal(f.data.caixas_base[0].pedido,'new');
});
test('contagem incorreta, alteração local e auditoria vencida nunca usam atalho',async()=>{
 for(const reason of ['count','local','expired']){
  const f=new Fixture();let scans=0;
  if(reason==='local')f.data.caixas_base=f.data.caixas_base.slice();
  if(reason==='expired')f.caixasSnapshotProof.auditedAt-=3600001;
  configure({getCaixasRevision:async()=> '1:old',getDurableCaixasMetadata:async()=>({revision:'1:old',count:reason==='count'?2:1}),loadDurableCaixasFromUpstash:async()=>null,carregarSnapshotCaixas:async()=>{scans++;return {revision:'1:old',items:[{id:'a',caixa:'A'}]}}});
  await f.reloadCaixasSnapshot(true);assert.equal(scans,1,reason);
 }
});
test('consultas simultâneas do mesmo código compartilham somente uma leitura; falhas não são cacheadas',async()=>{
 const f=new Fixture();let calls=0,fail=false;
 f.remote=async()=>{calls++;await Promise.resolve();if(fail)throw Error('offline');return undefined};
 await Promise.all(Array.from({length:30},()=>f.findCaixaByCode(' A ')));assert.equal(calls,1);
 fail=true;await assert.rejects(f.findCaixaByCode('A'),/offline/);fail=false;await f.findCaixaByCode('A');assert.equal(calls,3);
});
