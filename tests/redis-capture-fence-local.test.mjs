import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import Redis from 'ioredis';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const port=()=>new Promise((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(e=>e?reject(e):resolve(p));});});

test('local ACL fence rejects direct, Lua and ACL writes while a separate administrator can restore it',{skip:!process.env.CD_TEST_REDIS_BINARY,timeout:20000},async()=>{
 const p=await port(),initial=randomBytes(32).toString('hex'),adminSecret=randomBytes(32).toString('hex'),readSecret=randomBytes(32).toString('hex');
 const child=spawn(process.env.CD_TEST_REDIS_BINARY,['-'],{windowsHide:true,stdio:['pipe','ignore','ignore']});child.stdin.on('error',()=>{});child.stdin.end(`bind 127.0.0.1\nprotected-mode yes\nport ${p}\nsave ""\nappendonly no\nrequirepass ${initial}\n`);
 let original,admin,reader;
 const connect=async(username,password)=>{for(let i=0;i<60;i++){const c=new Redis({host:'127.0.0.1',port:p,username,password,lazyConnect:true,enableOfflineQueue:false,retryStrategy:null,connectTimeout:400});c.on('error',()=>{});try{await c.connect();return c;}catch{c.disconnect();await wait(100);}}throw Error('fixture_start_failed');};
 try{
  original=await connect('default',initial);await original.hset('base:test','field','fixture');
  await original.call('ACL','SETUSER','fixture_admin','reset','on','>'+adminSecret,'~*','+@all');
  await original.call('ACL','SETUSER','fixture_reader','reset','on','>'+readSecret,'~base:*','+get','+type','+hscan','+hlen','+hmget','+ping');
  admin=await connect('fixture_admin',adminSecret);reader=await connect('fixture_reader',readSecret);
  await admin.call('ACL','SETUSER','default','-@all','+get','+type','+hscan','+hlen','+hmget','+ping');
  assert.equal(await original.hlen('base:test'),1);assert.equal((await reader.hscan('base:test','0'))[1].length,2);
  await assert.rejects(original.set('base:test-new','fixture'),/NOPERM/);
  await assert.rejects(original.eval("return redis.call('SET',KEYS[1],ARGV[1])",1,'base:test-new','fixture'),/NOPERM/);
  await assert.rejects(original.call('ACL','SETUSER','default','+@all'),/NOPERM/);
  assert.equal(await admin.exists('base:test-new'),0);
  await admin.call('ACL','SETUSER','default','+@all');assert.equal(await original.ping(),'PONG');
 }finally{for(const c of [reader,original,admin])if(c)c.disconnect();if(child.exitCode===null&&!child.killed)child.kill();}
});
