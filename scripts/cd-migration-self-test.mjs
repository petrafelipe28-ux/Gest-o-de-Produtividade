import assert from 'node:assert/strict';
import {digest,reconcile,requireImportable,authorizedCorrection,aliasesFor} from './cd-migration-reconcile.mjs';
export function migrationFixture(count=1){
 const rows=Array.from({length:count},(_,i)=>({id:'launch-'+i,caixa:String(1600000000+i),pedido:String(530000000+i),separador_id:'sep',data:'2026-12-01T12:00:00Z',itens:1}));
 const raw=JSON.stringify(rows),key='upstash:lancamentos:month:2026-12:'+digest(raw);
 const snapshot={format:'operational-preliminary-v1',issues:[],summary:{changed:[]},strings:{
  'upstash:lancamentos:months:v1':JSON.stringify({version:1,parts:[{key,count,month:'2026-12'}]}),
  'upstash:supervisores':JSON.stringify([{id:'manager',name:'Synthetic',email:'synthetic@example.invalid',passwordHash:'preserve-synthetic-hash',passwordSalt:'preserve-synthetic-salt',cargo:'Gestor'}]),
  'upstash:separadores':JSON.stringify([{id:'sep',nome:'Synthetic',ativo:true}]),
  'upstash:tempos_operacao':'[]','upstash:tempos_ociosos':'[]','upstash:reinicios_produtividade':'[]',
  'upstash:config_tempos_operacao':'{"limiarPausaProlongadaMinutos":60}','upstash:metricas_controle':'{"corte_metricas_data":""}'
 },partitions:{[key]:raw},hashes:{'upstash:lancamentos:contingencia:v1':{pre:['1',null],post:['1',null],revisionPresent:true,countBefore:0,countAfter:0,entries:[]}}};
 return {snapshot,rows};
}
export function setFixtureReceipts(snapshot,receipts){
 const journal=snapshot.hashes['upstash:lancamentos:contingencia:v1'];
 journal.entries=receipts.map((r,i)=>['r:synthetic_receipt_'+i,JSON.stringify({fingerprint:'synthetic-fingerprint-'+i,response:{lancamentos:r.rows||[]},tempos:[],...r})]);
 journal.countBefore=journal.countAfter=journal.entries.length;
}
export async function testMigrationReconciliation(){
 const {snapshot,rows}=migrationFixture(4001),all=reconcile(snapshot);
 assert.equal(requireImportable(all).summary.selectedLaunches,4001);
 assert.equal(all.summary.remainingConfirmed,0);assert.equal(all.summary.authorityReady,false);
 assert.equal(all.records.find(r=>r.collection==='supervisores').data.passwordHash,'preserve-synthetic-hash');
 assert.equal(all.records.find(r=>r.collection==='supervisores').data.passwordSalt,'preserve-synthetic-salt');
 const fixture=migrationFixture(),row=fixture.rows[0];
 setFixtureReceipts(fixture.snapshot,[{rows:[],removedRows:[row]}]);
 const removed=requireImportable(reconcile(fixture.snapshot));
 assert.equal(removed.summary.removed,1);assert.equal(removed.summary.selectedLaunches,0);assert.equal(removed.summary.tombstonesPreserved,1);
 setFixtureReceipts(fixture.snapshot,[{rows:[{...row,itens:2}],correctedIds:[row.id]}]);
 assert.throws(()=>requireImportable(reconcile(fixture.snapshot)),/reconciliation_blocked/);
 setFixtureReceipts(fixture.snapshot,[{rows:[{...row,separador_id:'other'}],correctedIds:[row.id]}]);
 assert.equal(requireImportable(reconcile(fixture.snapshot)).summary.selectedLaunches,1);
 assert.equal(authorizedCorrection(row,{...row,itens:2},{firebaseCorrection:{originals:[row]}}),true);
 assert(aliasesFor('CX-000123').some(a=>aliasesFor('123').includes(a)));
 assert.deepEqual(aliasesFor('PED-000'),[]);
 assert.equal(authorizedCorrection(row,{...row,data:'2026-12-02T00:00:00Z'},{correctedIds:[row.id]}),false);
 console.log(JSON.stringify({status:'synthetic_reconciliation_pass',launches:all.summary.selectedLaunches,networkRequests:0,productionActivated:false}));
}
