import test from 'node:test';
import assert from 'node:assert/strict';
import {planOperationalPages,verifyOperationalPages,OPERATIONAL_PAGE_MAX_BYTES} from '../server/firestoreOperationalPartition.ts';
test('splits large snapshots without losing row order',()=>{
 const rows=Array.from({length:20},(_,i)=>({id:String(i),payload:'ç'.repeat(3000)}));
 const pages=planOperationalPages(rows,12_000);
 assert.ok(pages.length>1);
 assert.deepEqual(verifyOperationalPages(pages,rows.length),rows);
});
test('rejects an individual row larger than page budget',()=>{
 assert.throws(()=>planOperationalPages([{payload:'x'.repeat(5000)}],1024),/ROW_TOO_LARGE/);
});
test('rejects corrupted, reordered or missing pages',()=>{
 const pages=planOperationalPages([{id:1},{id:2}],1024);
 assert.throws(()=>verifyOperationalPages([{...pages[0],index:1}],2),/CORRUPT_PARTITION/);
 assert.throws(()=>verifyOperationalPages(pages,3),/CORRUPT_PARTITION/);
});
test('counts multibyte UTF-8 correctly',()=>{
 const pages=planOperationalPages([{payload:'ç'.repeat(2000)}],5000);
 assert.ok(pages[0].bytes>2000);
 assert.deepEqual(verifyOperationalPages(pages,1),[{payload:'ç'.repeat(2000)}]);
});
test('empty collection needs no pages',()=>assert.deepEqual(planOperationalPages([]),[]));
test('does not permit oversized page configuration',()=>assert.throws(()=>planOperationalPages([],OPERATIONAL_PAGE_MAX_BYTES+1),/INVALID_PARTITION/));
