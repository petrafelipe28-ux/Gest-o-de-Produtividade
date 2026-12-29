#!/usr/bin/env node
// Static conservative gate: never claims runtime readiness from source inspection.
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const read=p=>readFileSync(join(root,p),'utf8');
const startupPolicy=read('server/firestoreStartupPolicy.ts'),db=read('server/db.ts');
const files=[];
function walk(dir){for(const name of readdirSync(join(root,dir))){const p=join(dir,name);if(statSync(join(root,p)).isDirectory())walk(p);else if(p.endsWith('.ts'))files.push(p);}}
walk('server');files.push('server.ts');
const consumers=files.flatMap(p=>{const content=read(p);return content.split('\n').flatMap((line,i)=> /\b(getRedisClient|redisPrimaryEnabled|lookupRedisCaixa|updateRedisCaixa|removeRedisCaixa|publicarMutacaoLancamentos|marcarMutacaoLancamentos)\b/.test(line)?[{file:p,line:i+1}]:[]);});
const blockers=[
 {id:'startup_guard',unresolved:startupPolicy.includes('FIRESTORE_ONLY_NOT_READY')},
 {id:'operational_redis_consumers',unresolved:consumers.length>0,count:consumers.length},
 {id:'durable_fresh_recovery',unresolved:db.includes('this.data=fresh;')},
 {id:'emulator_e2e_evidence',unresolved:true,note:'Requires live emulator, login, CRUD and restart tests'},
 {id:'lint_build_evidence',unresolved:true,note:'Requires successful dependency install, lint and build'}
];
const result={ready:false,blockers,redisConsumerLocations:consumers};
if(process.argv.includes('--json'))console.log(JSON.stringify(result,null,2));
else console.log('FIRESTORE_ONLY_NOT_READY: '+blockers.filter(x=>x.unresolved).map(x=>x.id).join(', '));
process.exitCode=blockers.some(x=>x.unresolved)?1:0;
