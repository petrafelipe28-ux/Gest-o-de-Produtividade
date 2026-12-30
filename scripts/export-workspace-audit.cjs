// Builds a deliberately sanitized audit copy; never exports data, secrets or dependencies.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const dest=path.join(root,'CD-PRODUTIVIDADE-WORKSPACE-ATUAL.zip');
const stage=fs.mkdtempSync(path.join(os.tmpdir(),'cd-audit-sanitized-'));
const refresh=process.argv.includes('--refresh');
if(fs.existsSync(dest)&&!refresh)throw Error('audit_archive_already_exists');
const output=path.join(os.tmpdir(),path.basename(stage)+'-new.zip');
const allowExt=new Set(['.ts','.tsx','.js','.mjs','.cjs','.css','.html','.sh','.py']);
const dirs=['src','server','scripts','tests'];
const files=['server.ts','package.json','package-lock.json','bun.lock','tsconfig.json','vite.config.ts','index.html','firestore.rules','firestore.indexes.json','firebase.json','.env.example','docs/firestore-primary-homologation-checkpoint.md','docs/firestore-primary-sixth-round.md','docs/firestore-primary-cutover-review.md'];
let included=0,redactions=0;
function redact(input){
 let text=input;
 const replace=(pattern,replacement)=>{text=text.replace(pattern,(...args)=>{redactions++;return typeof replacement==='function'?replacement(...args):replacement;});};
 replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,'[PRIVATE KEY REMOVED]');
 replace(/\bAIza[0-9A-Za-z_-]{35}\b/g,'[REDACTED_API_KEY]');
 replace(/\b(?:sk|ghp|github_pat)_[A-Za-z0-9_-]{15,}\b/g,'[REDACTED_TOKEN]');
 replace(/\bAKIA[0-9A-Z]{16}\b/g,'[REDACTED_AWS_KEY]');
 replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/g,'https://redacted:redacted@');
 replace(/\bBearer\s+[A-Za-z0-9_-]{30,}\b/g,'Bearer REDACTED');
 replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,'[REDACTED_JWT]');
 replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'redacted@example.invalid');
 replace(/\bPLBc4nourMW6OsxipJWzVPop3Qg2\b/g,'REDACTED_FIREBASE_UID');
 replace(/\bFelipe\s+Petra\b/gi,'REDACTED_PERSON');
 replace(/\bFelipe\b/g,'REDACTED_PERSON');
 replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,'[REDACTED_CPF]');
 replace(/(["'`])\d{8,15}\1/g,(_m,q)=>q+'000000000'+q);
 replace(/C:\\Users\\[^\\\s"'`]+/gi,'C:\\Users\\REDACTED');
 replace(/https:\/\/[a-z0-9.-]+\.upstash\.io/gi,'https://redacted.invalid');
 return text;
}
function save(rel){
 const from=path.join(root,rel);if(!fs.existsSync(from)||!fs.statSync(from).isFile())return;
 const original=fs.readFileSync(from,'utf8');if(original.includes('\u0000'))return;
 const target=path.join(stage,rel);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,redact(original),'utf8');included++;
}
function walk(rel){
 for(const e of fs.readdirSync(path.join(root,rel),{withFileTypes:true})){
  if(e.name.startsWith('.')||e.isSymbolicLink())continue;
  const child=path.join(rel,e.name);
  if(e.isDirectory())walk(child);else if(e.isFile()&&allowExt.has(path.extname(e.name)))save(child);
 }
}
for(const d of dirs)if(fs.existsSync(path.join(root,d)))walk(d);
for(const f of files)save(f);
fs.writeFileSync(path.join(stage,'firebase-applet-config.json'),JSON.stringify({projectId:'cd-produtividade',firestoreDatabaseId:'(default)',apiKey:'[REDACTED]',authDomain:'[REDACTED]'},null,2),'utf8');
fs.writeFileSync(path.join(stage,'LEIA-ME-AUDITORIA.txt'),[
 'Copia sanitizada para auditoria: nao implantar nem usar como backup.',
 'Exclui dependencias, Git, dados, anexos, binarios, planilhas, arquivos .env reais e relatorios de dados.',
 'Emails, identidades, caminhos pessoais, numeros literais longos e padroes comuns de segredos foram substituidos.',
 'Essas substituicoes alteram codigo e fixtures; nao ha garantia de compilacao ou equivalencia funcional.',
 'A sanitizacao automatica nao garante identificar todos os dados pessoais. Revise antes de compartilhar.',
].join('\n'),'utf8');
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Compress-Archive -Path (Join-Path $env:CD_AUDIT_STAGING '*') -DestinationPath $env:CD_AUDIT_ZIP -CompressionLevel Optimal"],{env:{...process.env,CD_AUDIT_STAGING:stage,CD_AUDIT_ZIP:output},stdio:'inherit'});
const backup=path.join(os.tmpdir(),path.basename(stage)+'-previous.zip');
if(fs.existsSync(dest))fs.copyFileSync(dest,backup);
try{fs.copyFileSync(output,dest);}catch(error){if(fs.existsSync(backup))fs.copyFileSync(backup,dest);throw error;}
console.log(JSON.stringify({archive:dest,included,redactions,staging:stage}));
