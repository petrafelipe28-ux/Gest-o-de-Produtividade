import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
stripTypeScriptTypes(source); // Sintaxe de todo o arquivo, sem conectar serviços.
const between=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const methods=[
 between('  public async initialize()', '  private cloudCaixasTotal:'),
 between('  public async ensureCaixasAtualizadas(', '  private async reloadCaixasSnapshot(')
].join('\n');
function fixture(boxes, enabled) {
 const calls={sync:[],ensure:0,reload:0};
 const context={
   process:{env:{CAIXAS_ALLOW_UNVERIFIED_CACHE:enabled}},
   console:{log(){},warn(){}},
   loadDatabaseStateFromUpstash:async()=>({caixas_base:boxes}),
   saveDatabaseStateToUpstash:async()=>true
 };
 const code=`class Subject {
 data={caixas_base:[],separadores:[],supervisores:[],lancamentos:[],tempos_operacao:[],reinicios_produtividade:[],config_tempos_operacao:{}};
 caixasBaseStatus={ready:false};
 caixasFreshness={ensure:async()=>{calls.ensure++}};
 async initFirestoreSync(force){calls.sync.push(force);return true;}
 async reloadCaixasSnapshot(){calls.reload++;}
 ${methods}
 }; new Subject()`;
 context.calls=calls;
 const db=vm.runInNewContext(stripTypeScriptTypes(code),context);
 return {db,calls};
}
test('cache autorizado libera uso sem certificar integridade e sem validações',async()=>{
 const {db,calls}=fixture([{id:'a',caixa:'1'}],undefined);
 await db.initialize();await db.ensureCaixasAtualizadas();await db.ensureCaixasAtualizadas(true);await db.recarregarCaixasBase();
 assert.equal(db.caixasBaseStatus.ready,true);
 assert.equal(db.caixasBaseStatus.validated,false);
 assert.equal(db.caixasBaseStatus.mode,'unverified-cache');
 assert.deepEqual(calls.sync,[false]);
 assert.equal(calls.ensure,0);assert.equal(calls.reload,0);
});
test('cache ausente não recebe liberação indevida',async()=>{
 const {db,calls}=fixture([],undefined);await db.initialize();await db.ensureCaixasAtualizadas();
 assert.equal(db.caixasBaseStatus.ready,false);assert.deepEqual(calls.sync,[true]);assert.equal(calls.ensure,1);
});
test('configuração permite retornar à validação normal',async()=>{
 const {db,calls}=fixture([{id:'a',caixa:'1'}],'false');await db.initialize();await db.ensureCaixasAtualizadas();await db.recarregarCaixasBase();
 assert.equal(db.caixasBaseStatus.mode,undefined);assert.deepEqual(calls.sync,[true]);assert.equal(calls.ensure,1);assert.equal(calls.reload,1);
});
