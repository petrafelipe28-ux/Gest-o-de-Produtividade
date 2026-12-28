import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const methods=['IniciarTempoOcioso','FinalizarTempoOcioso','AddTempoOciosoManual','UpdateTempoOcioso','DeleteTempoOcioso'];
test('all five idle-time writes are serialized through one writer',()=>{
 for(const name of methods)assert.match(source,new RegExp(`public async ${name[0].toLowerCase()+name.slice(1)}\\([\\s\\S]*?return this\\.runTemposOciososWrite\\(\\(\\)=>this\\.perform${name}\\(`));
});
test('all five idle-time writes commit to operational Firestore before RAM updates',()=>{
 assert.equal((source.match(/if\(firestoreOnlyRequested\(\)\)await this\.commitFreshTemposOciosos\(/g)||[]).length,5);
 assert.match(source,/replace\('tempos_ociosos',expected,clean\)/);
});
test('automatic close does not re-enter the serialized writer and deadlock',()=>{
 assert.match(source,/await this\.performFinalizarTempoOcioso\(activePause\.id/);
});
