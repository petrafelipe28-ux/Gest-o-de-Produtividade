import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditAdministrativeReceiptCompatibility,checkAdministrativeReceiptCompatibility} from '../server/firestoreAdministrativeReceiptPreflight.ts';

test('preflight reconhece comprovante de lote e rejeita formatos legados sem reparo',()=>{
 const row={id:'l1',caixa:'CX-1',pedido:'PED-1',separador_id:'op'};
 const receipt={id:'receipt_1234567890123',fingerprint:'a'.repeat(64),
  rows:[row],response:{lancamentos:[row]},tempos:[]};
 assert.equal(checkAdministrativeReceiptCompatibility(receipt).compatible,true);
 assert.equal(checkAdministrativeReceiptCompatibility({...receipt,response:{lancamento:row}}).reason,'UNSUPPORTED_RECEIPT_SHAPE');
 assert.equal(checkAdministrativeReceiptCompatibility({...receipt,rows:[],response:{lancamentos:[row]}}).reason,'INCONSISTENT_RECEIPT');
 assert.equal(checkAdministrativeReceiptCompatibility({...receipt,removedRows:[row]}).reason,'INCONSISTENT_RECEIPT');
 assert.equal(auditAdministrativeReceiptCompatibility([receipt,receipt]).duplicateIds,true);
 assert.equal(auditAdministrativeReceiptCompatibility([receipt]).compatible,true);
});
