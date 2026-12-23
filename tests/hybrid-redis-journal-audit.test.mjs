import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['server/hybridRedisJournalAudit.ts'],bundle:true,platform:'node',format:'esm',write:false,external:['ioredis','firebase/*','firebase']});
const {scanRedisJournalReceipts}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const receipt=JSON.stringify({fingerprint:'abc',rows:[],tempos:[],response:{ok:true}});
function fake(){
 let revision='243';
 const pages={'0':['7',['__revision','243','r:first',receipt]],'7':['0',['a:alias','r:first','r:second',receipt]]};
 return {client:{hget:async()=>revision,hlen:async()=>4,hscan:async(_,cursor)=>pages[cursor]},pages,setRevision:v=>revision=v};
}
test('scans all Redis receipts read-only with stable journal revision',async()=>{
 const x=fake(),r=await scanRedisJournalReceipts(x.client);
 assert.equal(r.revision,'243');assert.equal(r.fieldCount,4);assert.equal(r.receipts.length,2);assert.equal(r.complete,true);
});
test('rejects changed revision before returning data',async()=>{
 const x=fake(),scan=x.client.hscan;
 x.client.hscan=async(...args)=>{const r=await scan(...args);if(args[1]==='7')x.setRevision('244');return r;};
 await assert.rejects(scanRedisJournalReceipts(x.client),/revision_changed_during_scan/);
});
test('duplicate receipts and scan loops block incomplete audit',async()=>{
 const x=fake();x.pages['7']=['0',['r:first',receipt]];
 await assert.rejects(scanRedisJournalReceipts(x.client),/duplicate_or_invalid_field/);
 const y=fake();y.pages['7']=['7',['r:second',receipt]];
 await assert.rejects(scanRedisJournalReceipts(y.client),/scan_cycle/);
});
test('rejects silently omitted fields and changing HLEN without treating aliases as launches',async()=>{
 const x=fake();x.pages['7']=['0',['r:second',receipt]];
 await assert.rejects(scanRedisJournalReceipts(x.client),/field_count_mismatch/);
 const y=fake();let calls=0;y.client.hlen=async()=>++calls===1?4:5;
 await assert.rejects(scanRedisJournalReceipts(y.client),/field_count_mismatch/);
});
test('requires the scanned revision field to match the fenced revision',async()=>{
 const x=fake();x.pages['0']=['7',['__revision','242','r:first',receipt]];
 await assert.rejects(scanRedisJournalReceipts(x.client),/revision_field_mismatch/);
 const y=fake();y.pages['0']=['7',['other','x','r:first',receipt]];
 await assert.rejects(scanRedisJournalReceipts(y.client),/revision_field_missing/);
});
test('audits a large mixed hash while counting receipt rows separately',async()=>{
 const entries=[['__revision','7']];
 for(let i=0;i<3000;i++)entries.push(['r:'+i,JSON.stringify({fingerprint:'x',rows:[{id:'a'+i},{id:'b'+i}],tempos:[],response:{ok:true}})],['a:'+i,'r:'+i]);
 const client={hget:async()=>'7',hlen:async()=>entries.length,hscan:async(_key,cursor)=>{
  const start=Number(cursor),page=entries.slice(start,start+200),next=start+page.length;
  return [next===entries.length?'0':String(next),page.flat()];
 }};
 const result=await scanRedisJournalReceipts(client);
 assert.equal(result.fieldCount,6001);assert.equal(result.receipts.length,3000);
 assert.equal(result.receipts.reduce((sum,item)=>sum+item.receipt.rows.length,0),6000);
});
test('invalid receipt and page limit reject',async()=>{
 const x=fake();x.pages['0']=['0',['r:first','not json']];
 await assert.rejects(scanRedisJournalReceipts(x.client),/invalid_receipt_json/);
 const y=fake();await assert.rejects(scanRedisJournalReceipts(y.client,{maxPages:1}),/page_limit_exceeded/);
});
test('outage does not produce partial audit',async()=>{
 const x=fake();x.client.hscan=async()=>{throw Error('redis offline');};
 await assert.rejects(scanRedisJournalReceipts(x.client),/redis offline/);
});
