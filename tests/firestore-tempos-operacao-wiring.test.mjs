import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const method=src.slice(src.indexOf('public async registrarConfirmacaoLote('),src.indexOf('private async prepararConfirmacaoLote('));
test('single beep writer uses a serialized Firestore-only path',()=>{
 assert.match(method,/runTemposOperacaoWrite\(async/);
 assert.match(method,/await this\.commitFreshTemposOperacao/);
});
test('RAM mutation follows durable Firestore commit',()=>{
 assert.ok(method.indexOf('await this.commitFreshTemposOperacao')<method.indexOf('this.data.tempos_operacao.unshift(tempo)'));
});
test('Redis last-beep cache is bypassed for Firestore-only',()=>{
 assert.match(method,/if\(!firestoreOnlyRequested\(\)\)/);
 const prepare=src.slice(src.indexOf('private async prepararConfirmacaoLote('),src.indexOf('let diffMs = 0;',src.indexOf('private async prepararConfirmacaoLote(')));
 assert.match(prepare,/firestoreOnlyRequested\(\) \? null : await getOperadorUltimoBip/);
});
