// Read-only Redis ACL setup/verification. Never opens with default credentials
// or logs passwords. Production setup requires explicit maintenance flags.
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';

export const MIGRATION_ACL_USER='migracao_ro';
export const MIGRATION_READ_COMMANDS=[
 'get','type','scan','hscan','hlen','hmget','hgetall','ping','select'
];
export const MIGRATION_KEY_PATTERNS=[
 '~upstash:*','~base:*','~caixas:*','~cd:*','~sharepoint:*','~operador:*','~metricas:*'
];

export function buildMigrationAclArgs(password){
 if(typeof password!=='string'||password.length<24)throw Error('migration_acl_password_required');
 return [
  'SETUSER',MIGRATION_ACL_USER,'reset','on','>'+password,
  'resetkeys','resetcommands',...MIGRATION_KEY_PATTERNS,
  ...MIGRATION_READ_COMMANDS.map(command=>'+'+command)
 ];
}

function envFlag(value){return typeof value==='string'&&['true','1','yes','on'].includes(value.trim().toLowerCase());}
function safeError(error){
 const message=String(error?.message||'');
 if(/NOPERM|WRONGPASS|NOAUTH|ACL|NOPROTO|noauth|noperm/i.test(message))return 'redis_acl_error';
 return 'redis_connection_error';
}
function connection(env){
 const host=env.CD_MIGRATION_REDIS_HOST?.trim();
 const port=Number(env.CD_MIGRATION_REDIS_PORT||'6379');
 if(!host||!/^[A-Za-z0-9.-]+$/.test(host)||!Number.isSafeInteger(port)||port<1||port>65535)throw Error('redis_connection_config_required');
 const tls=env.CD_MIGRATION_REDIS_TLS==='true';
 return {host,port,username:env.CD_MIGRATION_REDIS_ADMIN_USERNAME?.trim(),password:env.CD_MIGRATION_REDIS_ADMIN_PASSWORD,tls:tls?{rejectUnauthorized:true}:undefined};
}

async function setup(env){
 if(!envFlag(env.CD_MIGRATION_CAPTURE_AUTHORIZED)||env.CD_MIGRATION_PAUSED!=='yes'||env.CD_MIGRATION_MAINTENANCE!=='true'){
  throw Error('migration_pause_required');
 }
 const password=env.CD_MIGRATION_REDIS_MIGRATION_PASSWORD;
 if(typeof password!=='string'||password.length<24)throw Error('migration_acl_password_required');
 const options=connection(env);
 if(!options.username||options.username===MIGRATION_ACL_USER||!options.password)throw Error('admin_acl_credentials_required');
 const redis=new Redis({...options,maxRetriesPerRequest:1,connectTimeout:10000,lazyConnect:true});
 try{
  await redis.connect();
  await redis.call('ACL','SETUSER',...buildMigrationAclArgs(password).slice(1));
  const acl=await redis.call('ACL','GETUSER',MIGRATION_ACL_USER);
  let saved=true;try{await redis.call('ACL','SAVE');}catch{saved=false;}
  console.log(JSON.stringify({status:'migration_acl_configured',user:MIGRATION_ACL_USER,aclReadBack:Array.isArray(acl),aclSave:saved,payloadsLogged:false}));
 }finally{await redis.quit().catch(()=>redis.disconnect());}
}

async function validate(env){
 if(env.CD_MIGRATION_PAUSED!=='yes')throw Error('migration_pause_required');
 const host=env.CD_MIGRATION_REDIS_HOST?.trim();
 const port=Number(env.CD_MIGRATION_REDIS_PORT||'6379');
 if(!host||!/^[A-Za-z0-9.-]+$/.test(host)||!Number.isSafeInteger(port)||port<1||port>65535)throw Error('redis_connection_config_required');
 const password=env.CD_MIGRATION_REDIS_MIGRATION_PASSWORD;
 if(!password||password.length<24)throw Error('migration_acl_password_required');
 const tls=env.CD_MIGRATION_REDIS_TLS==='true';
 const redis=new Redis({host,port,username:MIGRATION_ACL_USER,password,tls:tls?{rejectUnauthorized:true}:undefined,maxRetriesPerRequest:1,connectTimeout:10000,lazyConnect:true});
 try{
  await redis.connect();
  await redis.ping();
  const scan=await redis.scan(0,'COUNT','100');
  if(!Array.isArray(scan)||typeof scan[0]==='undefined')throw Error('migration_acl_read_failed');
  const probe='_migration_acl_probe_'+randomUUID();
  let write='noperm';
  try{await redis.set(probe,'should-be-denied');write='unexpectedly_allowed';}
  catch(error){if(safeError(error)==='redis_acl_error')write='noperm';else throw error;}
  let acl='noperm';
  try{await redis.call('ACL','GETUSER',MIGRATION_ACL_USER);acl='unexpectedly_allowed';}
  catch(error){if(safeError(error)==='redis_acl_error')acl='noperm';else throw error;}
  if(write!=='noperm'||acl!=='noperm')throw Error('migration_acl_mutability_or_admin_detected');
  console.log(JSON.stringify({status:'migration_acl_validation_pass',user:MIGRATION_ACL_USER,ping:true,scan:true,writeTest:'noperm',adminAclTest:'noperm',payloadsLogged:false}));
 }finally{await redis.quit().catch(()=>redis.disconnect());}
}

async function main(){
 const mode=process.argv.includes('--setup')?'setup':process.argv.includes('--validate')?'validate':null;
 if(!mode)throw Error('mode_required');
 if(mode==='setup')await setup(process.env);else await validate(process.env);
}
if(process.argv[1]?.endsWith('cd-migration-redis-acl.mjs')){
 main().catch(error=>{console.error(safeError(error));process.exitCode=1;});
}
