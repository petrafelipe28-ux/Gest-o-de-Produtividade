import test from 'node:test';
import assert from 'node:assert/strict';
import {RetryBackoff} from '../server/retryBackoff.ts';
test('automatic failures back off and cap, success resets',()=>{
 let now=1000;const b=new RetryBackoff(240000,900000,()=>now);
 assert.equal(b.ready(),true);
 for(const delay of [240000,480000,900000,900000]){
  assert.equal(b.failure(),delay);assert.equal(b.ready(),false);
  now+=delay-1;assert.equal(b.ready(),false);now++;assert.equal(b.ready(),true);
 }
 b.success();assert.equal(b.ready(),true);assert.equal(b.failure(),240000);
});
