/** Isolated equivalent workload. No Redis/Firebase credentials or network requests. */
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {spawnSync,execFileSync} from 'node:child_process';
import {build} from 'esbuild';
const dir='.hybrid-benchmark';await mkdir(dir,{recursive:true});
const root=process.cwd();
try{
 const results=[];
 for(const variant of ['before','after']){
  const source=variant==='before'?(process.env.HYBRID_BASELINE_SERVER?await readFile(process.env.HYBRID_BASELINE_SERVER,'utf8'):execFileSync('git',['show','b7beabaedd3a3e44bf1532f4d56e0f07f0456238:server.ts'],{encoding:'utf8',maxBuffer:2_000_000})):await readFile('server.ts','utf8');
  const start=source.indexOf("app.get('/api/caixas_base',"),end=source.indexOf("app.get('/api/caixas_base_stats'",start);if(start<0||end<0)throw Error('Missing actual page route');
  const imports=variant==='before'?"import NodeCache from 'node-cache';const myCache=new NodeCache({stdTTL:1200,checkperiod:0,useClones:false});":"import {BoundedCache} from './server/boundedCache';const myCache=new BoundedCache();";
  const code=`${imports}
import {CaixaLookupIndex} from './server/caixaLookupIndex';
const rows=Array.from({length:30000},(_,i)=>({id:'cx_'+i,caixa:String(1600000000+i),pedido:String(530000000+i),itens:7,data_captacao:'2026-12-14T12:00:00Z'}));
const index=new CaixaLookupIndex();let handler,redisReads=0,redisWrites=0;
const app={get:(_path,h)=>handler=h};const DEFAULT_REDIS_TTL=2400;
const redisGet=async()=>{redisReads++;return null;},redisSet=async()=>{redisWrites++;};
const db={getCaixasBaseCacheVersion:()=>1,getCaixasBaseStats:()=>({total:30000,totalSeparadas:0,totalPendentes:30000}),getCaixasBasePaginated:({offset=0,limit=50})=>({data:rows.slice(offset,offset+limit),total:30000,totalBase:30000,totalPages:600}),findCaixaByCode:async code=>index.find(rows,code)};
${source.slice(start,end)}
index.find(rows,rows[0].caixa);global.gc?.();const before=process.memoryUsage();const started=performance.now();let requests=0;
await Promise.all(Array.from({length:5},async(_,operator)=>{for(let i=0;i<1000;i++){const offset=((i*5+operator)%600)*50;const response={json:v=>{if(v.totalBase!==30000)throw Error('Incorrect total');requests++;},status:()=>response};await handler({query:{offset:String(offset),limit:'50'}},response);const found=index.find(rows,rows[(i*5+operator)%rows.length].caixa);if(found.itens!==7)throw Error('Incorrect material quantity');}}));
global.gc?.();const after=process.memoryUsage();console.log(JSON.stringify({variant:${JSON.stringify(variant)},boxes:rows.length,operators:5,requests,elapsedMs:Math.round(performance.now()-started),redisReads,redisWrites,firestoreCalls:0,cacheKeys:myCache.keys().length,rssBytes:after.rss,heapUsedBytes:after.heapUsed,heapDeltaBytes:after.heapUsed-before.heapUsed,peakRssBytes:process.resourceUsage().maxRSS*1024}));`;
  const compiled=await build({stdin:{contents:code,loader:'ts',resolveDir:root},bundle:true,platform:'node',format:'esm',packages:'external',write:false});
  const file=dir+'/'+variant+'.mjs';await writeFile(file,compiled.outputFiles[0].text);
  const child=spawnSync(process.execPath,['--expose-gc',file],{encoding:'utf8',timeout:60000,env:{...process.env,REDIS_URL:'',NODE_ENV:'test'}});if(child.status!==0)throw Error(child.stderr.slice(0,500));
  results.push(JSON.parse(child.stdout.trim().split('\n').at(-1)));
 }
 console.log(JSON.stringify({scope:'Local synthetic workload; remote commands mocked, memory and time measured on this executor; not a Render benchmark.',results},null,2));
}finally{await rm(dir,{recursive:true,force:true});}
