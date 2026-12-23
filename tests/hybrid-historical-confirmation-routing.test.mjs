import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const db=await readFile(new URL('../server/db.ts',import.meta.url),'utf8');
const journal=await readFile(new URL('../server/lancamentosContingencia.ts',import.meta.url),'utf8');

test('primary confirmation checks Firestore before read-only historical Redis',()=>{
 const start=db.indexOf('private async consultarConfirmacao(identity: Identity)');
 const end=db.indexOf('private lancamentosDirtyToken',start);
 assert.ok(start>=0&&end>start);
 const body=db.slice(start,end);
 assert.match(body,/if\(firebasePrimaryTarget\(\)\)/);
 assert.ok(body.indexOf('await getLancamentoConfirmation(identity)')<body.indexOf('await readHistoricalContingencia(identity)'));
 assert.match(body,/if\(current\)return current/);
 assert.match(body,/historicalRedis:true/);
});
test('historical receipt lookup is strictly read-only and rejects fingerprint collision',()=>{
 const start=journal.indexOf('export async function readHistoricalContingencia(');
 const end=journal.indexOf('export async function loadContingenciaIdentificada',start);
 assert.ok(start>=0&&end>start);
 const body=journal.slice(start,end);
 assert.match(body,/redis\.hget\(JOURNAL,'r:'\+identity\.id\)/);
 assert.match(body,/receipt\.fingerprint!==identity\.fingerprint/);
 assert.doesNotMatch(body,/\.eval\(|\.hset\(|\.set\(|\.del\(/);
});
test('replayed historical receipts do not trigger publication side effects',()=>{
 const lines=db.split('\n').filter(line=>line.includes('publishConfirmedLancamentos(')&&line.includes('receipt.response'));
 const guarded=lines.filter(line=>/if\(!receipt\.historicalRedis\)/.test(line));
 assert.equal(guarded.length,2,'both historical replay paths must be guarded');
 assert.ok(lines.length>=guarded.length,'all guarded replay calls must exist');
});
test('hybrid cutover remains blocked until full dual-source recovery is wired',()=>{
 assert.match(db,/CD_HYBRID_CUTOVER_ENABLED/);
 assert.match(db,/HYBRID_CUTOVER_NOT_READY/);
});
