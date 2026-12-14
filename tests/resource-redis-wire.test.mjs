import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import Redis from 'ioredis';
import {build} from 'esbuild';
const built=await build({entryPoints:['server/resourceBudgetManager.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {ResourceBudgetManager}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
// Synthetic local RESP transport; production Lua has separate executable Lua tests.
function parse(buffer){
 const line=buffer.indexOf('\r\n');if(line<0)return;const count=Number(buffer.subarray(1,line));let offset=line+2;const args=[];
 for(let i=0;i<count;i++){const end=buffer.indexOf('\r\n',offset);if(end<0)return;const length=Number(buffer.subarray(offset+1,end));offset=end+2;if(buffer.length<offset+length+2)return;args.push(buffer.subarray(offset,offset+length).toString());offset+=length+2;}return {args,offset};
}
const bulk=s=>'$'+Buffer.byteLength(s)+'\r\n'+s+'\r\n';
test('actual ioredis TCP, handshake and pipeline keep ordering with amortized reservations',async()=>{
 let reservations=0,reads=0;const server=net.createServer(socket=>{let pending=Buffer.alloc(0);socket.on('data',chunk=>{pending=Buffer.concat([pending,chunk]);let parsed;while(parsed=parse(pending)){pending=pending.subarray(parsed.offset);const [raw,...args]=parsed.args,command=raw.toLowerCase();if(command==='eval'){reservations++;const amount=Number(args[7]);socket.write('*3\r\n'+bulk('reserved')+bulk(String(amount*reservations))+bulk(String(amount*reservations)));}else if(command==='get'){reads++;socket.write(bulk(args[0]));}else socket.write('+OK\r\n');}});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const client=new Redis({host:'127.0.0.1',port:server.address().port,lazyConnect:true,enableReadyCheck:false,retryStrategy:()=>null,connectTimeout:1000});
 try{const manager=new ResourceBudgetManager({REDIS_USAGE_BASELINE_MONTH:'2026-12',REDIS_MONTHLY_COMMANDS_BASELINE:'381835'},()=>Date.parse('2026-12-14T12:00:00Z'));manager.attachRedis(client);
  assert.equal(await client.get('base:first'),'base:first');
  const result=await client.pipeline().get('base:second').get('base:third').exec();assert.deepEqual(result,[[null,'base:second'],[null,'base:third']]);
  assert.equal(reads,3);assert.equal(reservations,1);
 }finally{client.disconnect();await new Promise(resolve=>server.close(resolve));}
});
