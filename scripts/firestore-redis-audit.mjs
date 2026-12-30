#!/usr/bin/env node
// Static migration audit. Does not contact Redis, Firebase or production services.
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const read=(file)=>fs.readFileSync(path.join(root,file),'utf8');
const sources=['server.ts','server/db.ts'];
const rules=[
 {id:'FS-001',severity:'critical',file:'server/firestoreStartupPolicy.ts',pattern:/if\(policy\.firestoreOnly\)throw Object\.assign\(Error\('FIRESTORE_ONLY_NOT_READY'\)/g,description:'Inicialização Firestore-only ainda bloqueada'},
 {id:'FS-009',severity:'critical',file:'server/db.ts',pattern:/FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED/g,description:'Operações legadas de lançamentos ainda dependem de diário Redis'},
 {id:'FS-002',severity:'critical',file:'server/db.ts',pattern:/FIRESTORE_ONLY_LANCAMENTO_EDIT_NOT_READY/g,description:'Edição de lançamentos sem gravação operacional Firestore-only'},
 {id:'FS-003',severity:'critical',file:'server/db.ts',pattern:/FIRESTORE_ONLY_LANCAMENTO_DELETE_NOT_READY/g,description:'Exclusão de lançamentos sem gravação operacional Firestore-only'},
 {id:'FS-004',severity:'high',file:'server.ts',pattern:/recordRecoveryScan\(getRedisClient\(/g,description:'Fila de contingência Redis ainda presente; verificar seleção de backend'},
 {id:'FS-005',severity:'high',file:'server.ts',pattern:/redis\.hgetall\(RECOVERY_INBOX\)/g,description:'Consulta de fila Redis ainda presente; verificar seleção de backend'},
 {id:'FS-006',severity:'high',file:'server/db.ts',pattern:/loadDatabaseStateFromUpstash\(/g,description:'Bootstrap legado Upstash ainda presente; confirmar isolamento do modo novo'},
 {id:'FS-007',severity:'medium',file:'server.ts',pattern:/redisGet\(redisKey\)/g,description:'Cache de listagem Redis ainda presente; confirmar isolamento'},
 {id:'FS-008',severity:'medium',file:'server.ts',pattern:/redisSet\(redisKey,/g,description:'Gravação de cache Redis ainda presente; confirmar isolamento'},
];
const findings=rules.flatMap(rule=>{const content=read(rule.file);return [...content.matchAll(rule.pattern)].map(match=>({id:rule.id,severity:rule.severity,file:rule.file,line:content.slice(0,match.index).split('\n').length,description:rule.description}));});
const inventory=sources.map(file=>({file,redisReferences:(read(file).match(/\bredis\b|upstash/gi)||[]).length,firestoreOnlyBranches:(read(file).match(/firestoreOnlyRequested\(\)/g)||[]).length}));
const report={scope:'Static code audit; not a runtime or emulator validation',findings,inventory,productionTouched:false};
if(process.argv.includes('--json'))console.log(JSON.stringify(report,null,2));
else {console.log('Firestore-only / Redis audit (static)');for(const item of findings)console.log(`${item.severity.toUpperCase()} ${item.id} ${item.file}:${item.line} ${item.description}`);console.log('\nInventory:',JSON.stringify(inventory));}
if(process.argv.includes('--strict')&&findings.some(x=>x.severity==='critical'))process.exitCode=2;
