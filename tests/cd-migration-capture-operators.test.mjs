import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectCaptureOperatorIds} from '../scripts/cd-migration-capture.mjs';

test('operator state scan uses launch operator ID instead of each launch ID',()=>{
 const operators=collectCaptureOperatorIds({'upstash:separadores':JSON.stringify([{id:'operator-1'}])},{month:JSON.stringify([{id:'launch-1',separador_id:'operator-1'},{id:'launch-2',separador_id:'operator-2'}])});
 assert.deepEqual(operators,['operator-1','operator-2']);
});
