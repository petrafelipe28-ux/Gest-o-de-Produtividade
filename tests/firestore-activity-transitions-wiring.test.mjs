import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../server/db.ts',import.meta.url),'utf8');
const section=source.slice(source.indexOf('private activityWriteTail:'),source.indexOf('public getReiniciosProdutividade()'));
test('fresh activity transitions are serialized and use operational CAS',()=>{
 assert.match(section,/activityWriteTail\.then\(operation\)/);
 assert.match(section,/replace\('estados_atividade',expected,clean\)/);
 assert.match(section,/freshOperationalRevisions\.set\('estados_atividade',next\.revision\)/);
});
test('both activity transitions persist before mutating RAM',()=>{
 const closing=section.slice(section.indexOf('private async performEncerrarAtividadeOperador'),section.indexOf('public async reabrirAtividadeOperador'));
 const reopening=section.slice(section.indexOf('private async performReabrirAtividadeOperador'));
 assert.ok(closing.indexOf('await this.commitFreshActivityState(novoEstado)')<closing.indexOf('this.data.estados_atividade[existingIdx] = novoEstado'));
 assert.ok(reopening.indexOf('await this.commitFreshActivityState(estado)')<reopening.indexOf('this.data.estados_atividade[existingIdx] = estado'));
});
test('legacy activity writes and redis cache are skipped in fresh mode',()=>{
 assert.match(section,/if\(!firestoreOnlyRequested\(\)\)setOperadorEstadoAtividade\(novoEstado\)/);
 assert.match(section,/if\(!firestoreOnlyRequested\(\)\)setOperadorEstadoAtividade\(estado\)/);
 assert.match(section,/else await salvarEstadoAtividadeFirestore\(novoEstado\)/);
 assert.match(section,/else await salvarEstadoAtividadeFirestore\(estado\)/);
});
test('closing bypasses legacy lancamentos queue in fresh mode',()=>{
 assert.match(section,/if\(firestoreOnlyRequested\(\)\)return this\.runActivityWrite\(\(\)=>this\.performEncerrarAtividadeOperador\(params\)\)/);
});
