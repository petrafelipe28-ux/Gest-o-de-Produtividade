import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes,scryptSync} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {migrationFixture} from '../scripts/cd-migration-self-test.mjs';

const importer=fileURLToPath(new URL('../scripts/cd-migration-operational-import.mjs',import.meta.url));
const exporter=fileURLToPath(new URL('../scripts/cd-migration-operational-archive.mjs',import.meta.url));
const project='cd-produtividade';
const uid='PLBc4nourMW6OsxipJWzVPop3Qg2'; // public source constant; mock identity only
const password='synthetic-archive-password-only';
const archiveRoot='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/_migration_operational_archive/';
const digest=payload=>createHash('sha256').update(payload).digest('hex');
const str=stringValue=>({stringValue});
const num=value=>({integerValue:String(value)});
const fixture=()=>{
 const {snapshot}=migrationFixture(2);
 const salt=randomBytes(16),iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv);
 const payload=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(snapshot)))),cipher.final()]).toString('base64');
 const id=digest(payload),cut=Math.floor(payload.length/2),parts=[payload.slice(0,cut),payload.slice(cut)];
 const meta={status:str('preliminary_not_canonical'),digest:str(id),salt:str(salt.toString('hex')),iv:str(iv.toString('hex')),tag:str(cipher.getAuthTag().toString('hex')),parts:num(parts.length)};
 return {id,meta,parts:parts.map((payload,index)=>({payload:str(payload),checksum:str(digest(payload)),index:num(index)}))};
};
// No external request can escape this process: every fetch is replaced with a
// strict in-memory fixture. No actual secrets are inherited by the child.
const preload=`
import assert from 'node:assert/strict';
const f=JSON.parse(process.env.SYNTHETIC_MOCK);
const root=${JSON.stringify(archiveRoot)},project=${JSON.stringify(project)},uid=${JSON.stringify(uid)};
const jwt='synthetic.'+Buffer.from(JSON.stringify({sub:uid,aud:project,iss:'https://securetoken.google.com/'+project})).toString('base64url')+'.synthetic';
let reads=0;
globalThis.fetch=async(url,opts={})=>{
 const address=String(url);
 if(address==='https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=synthetic-api-key'){
  assert.equal(opts.method,'POST');
  assert.equal(JSON.parse(opts.body).returnSecureToken,true);
  return Response.json({localId:uid,idToken:jwt});
 }
 assert.equal(opts.method??'GET','GET','unexpected write attempted');
 assert.equal(opts.headers.Authorization,'Bearer '+jwt);
 assert(address.startsWith(root),'unexpected endpoint');
 const suffix=address.slice(root.length);
 reads++;
 assert(reads<=3,'read bound exceeded');
 if(suffix===f.id)return Response.json({fields:f.meta});
 const index=f.parts.findIndex((_,i)=>suffix===f.id+'-p'+i);
 assert(index>=0,'unexpected document');
 return Response.json({fields:f.parts[index]});
};
`;
const baseEnv=()=>Object.fromEntries(['PATH','Path','SYSTEMROOT','SystemRoot','WINDIR','TEMP','TMP','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
function run(f,secret=password){
 const mock='data:text/javascript;base64,'+Buffer.from(preload).toString('base64');
 return spawnSync(process.execPath,['--import',mock,importer,'--audit'],{
  encoding:'utf8',timeout:15000,
  env:{...baseEnv(),NODE_ENV:'test',SYNTHETIC_MOCK:JSON.stringify(f),
   CD_MIGRATION_CAPTURE_AUTHORIZED:'yes',CD_MIGRATION_OPERATIONAL_ARCHIVE:f.id,
   CD_MIGRATION_ARCHIVE_PASSWORD:secret,CD_MIGRATION_FIREBASE_API_KEY:'synthetic-api-key',
   CD_MIGRATION_FIREBASE_EMAIL:'synthetic@example.invalid',CD_MIGRATION_FIREBASE_PASSWORD:'synthetic-firebase-password'}
 });
}
function blocked(result,error){
 assert.ifError(result.error);assert.equal(result.status,1);
 assert.equal(result.stderr.trim(),error);assert.equal(result.stdout,'');
}
test('archive producer validates its own encryption without network or credentials',()=>{
 const r=spawnSync(process.execPath,[exporter,'--self-test'],{encoding:'utf8',timeout:15000,env:baseEnv()});
 assert.ifError(r.error);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/Archive encryption synthetic test passed/);
});
test('actual historical importer authenticates and decrypts a compatible synthetic archive, never writes',()=>{
 const r=run(fixture());assert.ifError(r.error);assert.equal(r.status,0,r.stderr);
 const lines=r.stdout.trim().split('\n').map(JSON.parse);
 assert.equal(lines[0].status,'reconciliation_report');assert.equal(lines[0].selectedLaunches,2);
 assert.deepEqual(lines[1],{status:'audit_only',firestoreGets:3,firestoreWrites:0,redisCommands:0,productionActivated:false});
});
test('wrong archive password fails closed with the current masked error',()=>{
 blocked(run(fixture(),password+'-wrong'),'import_failed');
});
test('changed authentication tag fails closed even when all ciphertext digests match',()=>{
 const f=fixture(),tag=Buffer.from(f.meta.tag.stringValue,'hex');tag[0]^=1;f.meta.tag=str(tag.toString('hex'));
 blocked(run(f),'import_failed');
});
test('a changed encrypted part is rejected before decrypting',()=>{
 const f=fixture();f.parts[0].payload=str('x'+f.parts[0].payload.stringValue);blocked(run(f),'archive_part_invalid');
});
