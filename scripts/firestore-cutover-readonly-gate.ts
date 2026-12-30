#!/usr/bin/env node
/** Read-only cutover gate. Both checks must pass in sequence:
 * 1. Redis baseline and overlay full-scan reconciliation, including revision stability.
 * 2. Firestore candidate integrity and operational page planning.
 * Does not publish, stage, or unlock any data. Never logs credentials or rows.
 */
import {spawnSync} from 'node:child_process';
const EXPECTED='b5ea089153125e687d6634b46addfa057c757379fb6bf1b6ce26b026d7e20f7d';
if(process.argv.length!==2)throw Error('READ_ONLY_NO_ARGUMENTS');
if(!process.env.UPSTASH_REDIS_REST_URL||!process.env.UPSTASH_REDIS_REST_TOKEN)
 throw Error('REDIS_CREDENTIALS_REQUIRED_LOCALLY');
function run(file:string){
 const result=spawnSync(process.execPath,['--import','tsx',file],{
  encoding:'utf8',env:process.env,maxBuffer:1024*1024*2,timeout:600000
 });
 if(result.error||result.status!==0)
  throw Error('CUTOVER_READ_ONLY_CHECK_FAILED:'+file+':'+(result.error?.message||result.status));
 const lines=result.stdout.trim().split('\n').filter(Boolean);
 const last=lines.at(-1);
 if(!last)throw Error('CUTOVER_CHECK_EMPTY');
 return JSON.parse(last) as Record<string,unknown>;
}
const redis=run('scripts/firestore-reconcile-redis-boxes.mjs');
if(redis.mode!=='READ_ONLY'||redis.sourceStable!==true||
 redis.candidateDigest!==EXPECTED||redis.candidateBoxes!==42564||
 redis.currentOverlay!==877||redis.redisReceipts!==6)
 throw Error('CUTOVER_SOURCE_CHANGED_RECONCILIATION_REQUIRED');
const cloud=run('scripts/firestore-plan-reconciled-box-promotion.ts');
if(cloud.result!=='BOX_OPERATIONAL_PROMOTION_PLAN_VERIFIED'||cloud.mode!=='READ_ONLY'||
 cloud.candidateDigest!==EXPECTED||cloud.boxes!==42564||
 cloud.operationalPromoted!==false||cloud.authorityReady!==false)
 throw Error('CUTOVER_CANDIDATE_CHANGED');
console.log(JSON.stringify({result:'CUTOVER_READ_ONLY_GATE_PASSED',project:'cd-produtividade',
 boxes:42564,candidateDigest:EXPECTED,redisFullScanVerified:true,
 candidatePages:cloud.candidatePages,operationalPages:cloud.operationalPages,
 sourceFreshnessChecked:true,operationalPromoted:false,sharepointChanged:false,
 authorityReady:false}));
