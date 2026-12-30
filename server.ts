import {claimFirestoreWriter,hasFirestoreWriterLease} from './server/firestoreBudget';
import {RetryBackoff} from './server/retryBackoff';
import {firebasePrimaryTarget,migrationPauseState,redisRequiredForStartup} from './server/migrationAuthority';
import {firestoreOnlyRequested} from './server/firestoreOnlyConfig';
import {evaluateStartupPolicy,assertFirestoreOnlyStartupSafe} from './server/firestoreStartupPolicy';
import {resourceBudget} from './server/resourceBudgetManager';
import {applicationBudgetEnabled,applicationCaps} from './server/firestoreApplicationBudget';
import {safeFirebaseReason} from './server/firestoreIdentityDiagnostics';
import {checkMonitoringAccess,observeFirestoreMetrics} from './server/firestoreMonitoringProbe';
import { RECOVERY_INBOX, normalizeRecoveryCode, recordRecoveryScan, recoveryPortalHtml } from './server/recoveryPortal';
import { positiveMaterials } from './src/utils/materialQuantity';
import {redisPrimaryWriteAllowed,assertPrimaryModeCompatible} from './server/redisPrimaryCaixas';
import {getDbUsage} from './server/dbUsage';
import { initializeFirestoreIdentity, isFirestoreIdentityReady, isFirestoreQuotaContingency, probeFirestoreQuotaRecovery, verifyMigrationHandoff, restorePublishedMigrationHandoff } from './server/firebase';
import { readSessionCookie } from './server/sessionSecurity';
import { createSecurity } from './server/securityMiddleware';
import {createFirestoreSessionStore,createFirestoreLoginRateLimitStore} from './server/firestoreSessionStore';
import {buildRecoveryScan,stageRecoveryScan,listFirestoreRecoveryScans} from './server/firestoreRecovery';
import {recoverFirestoreTasks} from './server/firestoreWorkerRuntime';
import { getRedisClient } from './server/redis';
import { summarizeLaunches } from './server/launchSummary';
import { getSaoPauloDateStr } from './src/utils/dateUtils';
import { reportedMaterials } from './src/utils/reportedMaterials';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { writeSync } from 'node:fs';
import * as xlsx from 'xlsx';
import { runStartupStage, OperationalRecoveryGate, requireOperationalStartup } from './server/startup';
import { db } from './server/db';
import { biparProduto, salvarProdutosLote, listarProdutos, alterarProdutoFirestore } from './server/firebase';
import { calculateRanking } from './server/ranking';
import { sharePointService } from './server/sharepoint';
import { myCache, invalidateCache } from './server/cache';
import { redis, redisGet, redisSet, redisDel, invalidateRedisCaixas, isRedisAvailable, isUpstashCloudActive, updateRedisCaixa, updateRedisCaixasLote, DEFAULT_REDIS_TTL } from './server/redis';
import { SSEMessage, Supervisor } from './src/types';
import { 
  ADMIN_MASTER_KEY, 
  FELIPE_DEFAULT_PASSWORD, 
  MASTER_ADMIN_EMAIL, 
  hashPassword, 
  verifyPassword, 
  isSuperiorRole, 
  isMasterAuthorized, 
  getHierarchyLevel,
  canEditUser,
  sanitizeSupervisor 
} from './server/authSecurity';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.RENDER === 'true' ? '0.0.0.0' : process.env.HOST || '0.0.0.0';
// Express 4 does not forward rejected async route handlers automatically.
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const register = (app as any)[method].bind(app);
  (app as any)[method] = (route: any, ...handlers: any[]) => register(route, ...handlers.map(handler =>
    typeof handler !== 'function' ? handler : (req: Request, res: Response, next: NextFunction) => {
      try { Promise.resolve(handler(req, res, next)).catch(next); } catch (error) { next(error); }
    }));
}






// Canonical records are never purged by memory protection. Refuse heavy new work before parsing.
app.use('/api',(req,res,next)=>{
 const root=req.path.split('/').filter(Boolean).slice(0,2).map(x=>/^[a-z_-]{1,32}$/i.test(x)?x:':id').join('/');
 resourceBudget.run(req.method+' /'+root,/auth|lancamentos/.test(root)?'critical':'normal',()=>{
  try{if(!['GET','HEAD','OPTIONS'].includes(req.method)&&/import|caixas_base/.test(root))resourceBudget.assertHeavy();next();}
  catch{return res.status(503).json({error:'Memória sob proteção. Aguarde antes de importar; dados e filas preservados.'});}
 });
});
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true, limit: '8mb' }));

if (!process.env.PUBLIC_APP_ORIGIN || !process.env.SESSION_SECRET || !process.env.ADMIN_MASTER_KEY) {
  throw new Error('Configure PUBLIC_APP_ORIGIN, SESSION_SECRET e ADMIN_MASTER_KEY antes de publicar a versão protegida.');
}
const recoveryGate=new OperationalRecoveryGate();
const startupPolicy=evaluateStartupPolicy();
const {redisPrimary,firestoreOnly}=startupPolicy;
// Security stores must follow the selected authority, never the legacy cache.
const firestorePrimary=startupPolicy.firebasePrimary;
const security = createSecurity({
 redis:getRedisClient,
 findUser:id=>db.getSupervisorById(id),
 secret:process.env.SESSION_SECRET,
 origin:new URL(process.env.PUBLIC_APP_ORIGIN).origin,
 production:process.env.NODE_ENV==='production',
 firestorePrimary,
 sessionStore:firestorePrimary?createFirestoreSessionStore():undefined,
 loginRateLimitStore:firestorePrimary?createFirestoreLoginRateLimitStore():undefined
});
const migrationPause=migrationPauseState();
const migrationMaintenance=migrationPause.effective;
function recoveredDependencies(){
  if(firestorePrimary)return isFirestoreIdentityReady() && hasFirestoreWriterLease() && db.hasRecoveredOperationalData();
  return isRedisAvailable() && (redisPrimary||isFirestoreIdentityReady()) && db.hasRecoveredOperationalData();
}
function recoveryPortalReady(){return startupPolicy.allowsRedisRecoveryPortal && !recoveryGate.ready() && isRedisAvailable() && isFirestoreIdentityReady() && db.hasRecoveryAccess();}
function recoveryRoute(method:string,p:string){return (method==='GET'&&['/api/auth/session','/api/recovery/operators','/api/recovery/lookup','/api/admin/recovery-queue'].includes(p))||(method==='POST'&&['/api/auth/login','/api/auth/logout','/api/recovery/scan'].includes(p));}
function operationalDataReady() {
  return recoveryGate.ready() && recoveredDependencies();
}
// Block ALL data/auth routes during startup, including GETs. Never serve default
// accounts, partial data, exports or run workers from an incomplete database.
app.use((req,res,next)=>{
  if(recoveryGate.ready())return next();
  if(req.method==='GET'&&req.path==='/api/health')return res.json({status:'ok'});
  if(req.method==='GET'&&req.path==='/api/ready')return res.status(503).json({status:'recovering'});
  if(recoveryPortalReady()){
    if(recoveryRoute(req.method,req.path))return next();
    if(req.method==='GET'&&!req.path.startsWith('/api/')){
      res.setHeader('Cache-Control','no-store');
      return res.status(200).type('html').send(recoveryPortalHtml());
    }
  }
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Retry-After','900');
  if(req.path.startsWith('/api/'))return res.status(503).json({error:'Recuperação segura dos dados em andamento. Nenhuma operação foi liberada.',status:'recovering'});
  return res.status(503).type('html').send('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gestão GB — Recuperação</title><body style="font:16px system-ui;background:#f6f1ea;color:#33252b;padding:40px"><h1>Gestão GB em recuperação segura</h1><p>O histórico operacional ainda não pôde ser validado. Os registros estão protegidos e nenhuma gravação está liberada.</p><p>Atualize a página para consultar a disponibilidade.</p></body></html>');
});

app.use('/api', (req, res, next) => {
  if(migrationMaintenance&&!['GET','HEAD','OPTIONS'].includes(req.method)&&!['/auth/login','/auth/logout','/auth/activity','/auth/unlock-session','/auth/verify-admin-key','/admin/picking/check-base','/caixas_base_check'].includes(req.path.toLowerCase().replace(/\/+$/,''))){
    res.setHeader('Retry-After','60');return res.status(503).json({error:'Manutenção de migração em andamento. Sua fila não foi confirmada; mantenha a lista para tentar novamente após a liberação.',code:'MIGRATION_MAINTENANCE'});
  }
  if(recoveryPortalReady()&&recoveryRoute(req.method,'/api'+req.path))return next();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.path.toLowerCase().replace(/\/+$/, '') !== '/auth/logout' &&
      !operationalDataReady()) {
    return res.status(503).json({ error: 'Aguarde a recuperação dos dados e da conexão antes de continuar.' });
  }
  if(redisPrimary&&req.method==='GET'&&['/stats/firestore','/produtos','/network-storage/download'].includes(req.path.toLowerCase().replace(/\/+$/, '')))return res.status(503).json({error:'Consulta ao Firebase ou exportação integral temporariamente suspensa.'});
  if ((redisPrimary||isFirestoreQuotaContingency()) && !['GET','HEAD','OPTIONS'].includes(req.method)) {
    const route=req.path.toLowerCase().replace(/\/+$/, '');
    const allowed=new Set(['/auth/login','/auth/logout','/auth/activity','/auth/unlock-session','/auth/verify-admin-key','/lancamentos','/lancamentos/batch','/admin/picking/import','/admin/picking/check-base','/caixas_base_check','/tempos-operacao/validar-exportacao']);
    if ((req.method !== 'POST' || !allowed.has(route))&&!(redisPrimary&&redisPrimaryWriteAllowed(req.method,route))) return res.status(503).json({error:'Operação indisponível nesta contingência. Gravações duráveis autorizadas no Redis permanecem disponíveis.'});
  }
  next();
});
const perfRoutes=new Set(['/lancamentos','/lancamentos/batch','/lancamentos/resumo','/admin/picking/import','/ranking','/caixas_base','/caixas_base_stats','/tempos-operacao/metricas','/separadores']);
const perfStats=new Map<string,{calls:number;totalMs:number;maxMs:number;slow:number}>();
app.use('/api',(req,res,next)=>{
 const route=req.path;if(!perfRoutes.has(route))return next();
 const key=req.method+' '+route,start=process.hrtime.bigint();
 res.once('finish',()=>{
  const ms=Number(process.hrtime.bigint()-start)/1e6;
  const stat=perfStats.get(key)||{calls:0,totalMs:0,maxMs:0,slow:0};
  stat.calls++;stat.totalMs+=ms;stat.maxMs=Math.max(stat.maxMs,ms);if(ms>=1000)stat.slow++;
  perfStats.set(key,stat);
 });next();
});
setInterval(()=>{
 if(!perfStats.size)return;
 console.info('[Desempenho] rotas:',JSON.stringify([...perfStats].map(([route,p])=>({route,calls:p.calls,avgMs:Math.round(p.totalMs/p.calls),maxMs:Math.round(p.maxMs),slow:p.slow}))));
 perfStats.clear();
},60_000).unref();
app.use('/api', security.middleware);
app.post('/api/auth/logout', security.logout);
app.post('/api/auth/activity', (_req,res)=>res.json({success:true}));
app.get('/api/auth/session', (req,res)=>res.json(sanitizeSupervisor(req.authenticatedUser as Supervisor)));
app.get('/api/recovery/operators', (_req,res)=>{
  if(firebasePrimaryTarget())return res.json(db.getSeparadores().filter((s:any)=>s.ativo).map((s:any)=>({id:s.id,nome:s.nome})));
  if(!recoveryPortalReady())return res.status(503).json({error:'Contingência indisponível; verifique a operação normal.'});
  res.json(db.recoveryOperators());
});
app.get('/api/recovery/lookup', (req,res)=>{
  if(firebasePrimaryTarget()){
    const code=normalizeRecoveryCode(req.query.code);
    const found=db.getCaixasBase().filter((c:any)=>String(c.caixa).trim().toUpperCase()===code);
    if(found.length!==1)return res.status(404).json({error:'Caixa não localizada de forma inequívoca na base Firestore.'});
    const {caixa,pedido,itens}=found[0];return res.json({caixa,pedido,itens,validated:true});
  }
  if(!recoveryPortalReady())return res.status(503).json({error:'Contingência indisponível; verifique a operação normal.'});
  const found=db.recoveryBox(normalizeRecoveryCode(req.query.code));
  if(!found)return res.status(404).json({error:'Caixa não localizada de forma inequívoca na cópia Redis; isso não comprova ausência na base oficial.'});
  res.json({...found,validated:false});
});
app.post('/api/recovery/scan', async(req,res)=>{
  if(firebasePrimaryTarget()){
    const operator=db.getSeparadores().find((s:any)=>s.id===req.body?.operatorId&&s.ativo);
    if(!operator)return res.status(400).json({error:'Selecione um separador ativo.'});
    const actor=req.authenticatedUser;if(!actor)return res.status(401).json({error:'Sessão inválida.'});
    const code=normalizeRecoveryCode(req.body?.code);
    const now=new Date();
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const scan=buildRecoveryScan(day,code,{id:operator.id,nome:operator.nome},{id:actor.id,name:actor.name},now);
    const saved=await stageRecoveryScan(scan);
    return res.status(saved.id===scan.id?201:409).json(saved);
  }
  if(!recoveryPortalReady())return res.status(503).json({error:'Contingência indisponível; verifique a operação normal.'});
  const operator=db.recoveryOperators().find(o=>o.id===req.body?.operatorId);
  if(!operator)return res.status(400).json({error:'Selecione um separador ativo.'});
  const actor=req.authenticatedUser;
  if(!actor)return res.status(401).json({error:'Sessão inválida.'});
  const result=await recordRecoveryScan(getRedisClient(),normalizeRecoveryCode(req.body?.code),operator,actor);
  res.json(result);
});
app.get('/api/admin/recovery-queue',async(_req,res)=>{
  if(firebasePrimaryTarget()){
    const items=await listFirestoreRecoveryScans();
    res.setHeader('Content-Disposition','attachment; filename="gestao-gb-bipagens-provisorias.json"');
    res.json({status:'pending-verification',items});
    return;
  }
  const redis=getRedisClient();if(!redis)return res.status(503).json({error:'Fila indisponível.'});
  const items=Object.values(await redis.hgetall(RECOVERY_INBOX)).map(raw=>JSON.parse(String(raw)));
  res.setHeader('Content-Disposition','attachment; filename="gestao-gb-bipagens-provisorias.json"');
  res.json({status:'pending-verification',items});
});

// Set up SSE Clients registry
interface SSEClient {
  sessionToken: string;
  id: string;
  res: Response;
  supervisorName: string;
  supervisorEmail: string;
  connectedAt: Date;
}

const sseClients = new Map<string, SSEClient>();

function broadcastSSE(type: SSEMessage['type'], payload: any, sender: string = 'Sistema') {
  if (!sseClients.size) return;
  if (type.startsWith('LANCAMENTO') || ['BASE_IMPORTED', 'CAIXA_UPDATED', 'CAIXA_DELETED', 'FULL_SYNC'].includes(type)) {
    payload = { ...payload, baseStats: db.getCaixasBaseStats() };
  }
  const message: SSEMessage = {
    type,
    payload,
    sender,
    timestamp: new Date().toISOString()
  };
  const dataString = `data: ${JSON.stringify(message)}\n\n`;

  for (const [clientId, client] of sseClients.entries()) {
    try {
      client.res.write(dataString);
    } catch (err) {
      console.warn(`Error writing to SSE client ${clientId}:`, err);
      sseClients.delete(clientId);
    }
  }
}

// Validate open streams without treating background heartbeats as user activity.
setInterval(() => {
  for (const [clientId, client] of sseClients.entries()) {
    void security.sessions.validate(client.sessionToken, id=>db.getSupervisorById(id)).then(user=>{
      if (!user) { sseClients.delete(clientId); client.res.end(); return; }
      client.res.write(`: heartbeat ${new Date().toISOString()}\n\n`);
    }).catch(()=>{sseClients.delete(clientId);client.res.end();});
  }
}, 20000);

// --- API ROUTES ---

// Local readiness only: no cloud reads, credentials or operational counts exposed.
app.get('/api/ready', (_req: Request, res: Response) => {
  const ready = operationalDataReady();
  res.setHeader('Cache-Control', 'no-store');
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'recovering', redisPrimary, firebasePrimary:firebasePrimaryTarget(),maintenance:migrationPause.maintenance,paused:migrationPause.paused,migrationPause:migrationPause.effective,maintenancePresent:migrationPause.maintenancePresent,pausedPresent:migrationPause.pausedPresent,maintenanceValid:migrationPause.maintenanceValid,pausedValid:migrationPause.pausedValid,commit:process.env.RENDER_GIT_COMMIT||null, missingMonths:ready?db.getMissingLaunchMonths():[] });
});

// Liveness only; readiness is exposed separately without operational details.
app.get('/api/health', (_req,res)=>res.json({status:'ok'}));

// -------------------------------------------------------------
// ROTA 1: Bipar um produto por vez (Entrada individual/instantânea)
// Invalida o cache após salvar com sucesso
// -------------------------------------------------------------
// ROTA 1: Bipar um produto por vez (Entrada individual/instantânea)
// Invalida o cache após salvar com sucesso
// -------------------------------------------------------------
app.post('/api/bipar', async (req: Request, res: Response) => {
  try {
    const { codigo, validade } = req.body;

    if (typeof codigo !== 'string' || !codigo.trim() || codigo.length > 100 || typeof validade !== 'string' || validade.length < 4 || validade.length > 100) {
      return res.status(400).json({ erro: 'Código e validade são obrigatórios.' });
    }

    try {
      const autor = req.authenticatedUser!.name;
      const id = await biparProduto({ codigo: codigo.trim(), validade: validade.trim(), operador: autor });
      db.addProduto({ id, codigo, validade, operador: autor });
      const dadosAtualizados = { 
        id, 
        codigo, 
        caixa: codigo, 
        validade, 
        operador: autor, 
        updatedAt: new Date().toISOString() 
      };
      invalidateCache('Produto registrado');
      return res.status(201).json({ status: 'sucesso', id, produto: dadosAtualizados });
    } catch {
      return res.status(503).json({ erro: 'Gravação do produto não confirmada. Confira antes de reenviar.' });
    }
  } catch (erro) {
    console.error('Erro ao bipar:', erro);
    return res.status(500).json({ erro: 'Erro interno ao salvar item.' });
  }
});

// -------------------------------------------------------------
// ROTA 2: Subir todos os códigos acumulados de uma vez (Batch Write)
// Atualiza o cache estrategicamente sem reset total
// -------------------------------------------------------------
app.post('/api/produtos/lote', async (req: Request, res: Response) => {
  try {
    const { produtos } = req.body; // Espera um array: [{ codigo, validade }, ...]

    if (!Array.isArray(produtos) || produtos.length === 0 || produtos.length > 500 ||
        produtos.some(p => typeof p?.codigo !== 'string' || !p.codigo.trim() || p.codigo.length > 100 ||
          typeof p.validade !== 'string' || p.validade.trim().length < 4 || p.validade.length > 100)) {
      return res.status(400).json({ erro: 'Envie até 500 produtos com código e validade válidos.' });
    }
    try {
      const saved = await salvarProdutosLote(produtos.map(p => ({
        codigo:p.codigo.trim(), validade:p.validade.trim(), operador:req.authenticatedUser!.name
      })));
      for (const item of saved) db.addProduto(item);
      invalidateCache('Lote de produtos registrado');
      return res.status(200).json({ status:'sucesso', mensagem:`${saved.length} produtos processados!`, produtos:saved });
    } catch {
      return res.status(503).json({ erro: 'Não foi possível confirmar o lote. Confira os produtos antes de reenviar.' });
    }
  } catch (erro) {
    console.error('Erro no lote:', erro);
    return res.status(500).json({ erro: 'Erro ao processar lote de produtos.' });
  }
});

// -------------------------------------------------------------
// ROTA 3: Visualização do estoque por ordem de vencimento (Paginado com Cache TTL e Refresh Bypass)
// -------------------------------------------------------------
app.get('/api/produtos', async (req: Request, res: Response) => {
  try {
    const isRefresh = req.query.refresh === 'true';
    const rawLimit = parseInt((req.query.limite || req.query.limit) as string, 10) || 50;
    const limite = Math.min(Math.max(1, rawLimit), 50); // Limite obrigatório (máximo 50)
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);

    const cacheKey = `produtos_page_${page}_limit_${limite}`;

    // 1. Verifica cache em memória RAM (se não for refresh forçado)
    if (!isRefresh) {
      const cached = myCache.get(cacheKey);
      if (cached) {
        return res.status(200).json(cached);
      }
    }

    const produtos = await listarProdutos(limite);

    // 3. Salva no cache com TTL de 1200 segundos (20 minutos)
    myCache.set(cacheKey, produtos, 1200);
    return res.status(200).json(produtos);
  } catch (erro) {
    return res.status(503).json({ erro: 'Estoque indisponível. Tente novamente.' });
  }
});

app.put('/api/produtos/:id', async (req: Request, res: Response) => {
  const updates: Record<string, string> = {};
  for (const key of ['status', 'codigo', 'validade', 'operador']) {
    const value = req.body[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !value.trim() || value.length > 100 || (key === 'validade' && value.trim().length < 4)) {
      return res.status(400).json({ error: 'Dados do produto inválidos.' });
    }
    updates[key] = value.trim();
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Informe os campos que deseja alterar.' });
  const updated = await alterarProdutoFirestore(req.params.id, updates);
  if (!updated) return res.status(404).json({ error: 'Produto não encontrado' });
  db.updateProduto(req.params.id, updated);
  invalidateCache('Produto atualizado');
  res.json({ success:true, id:req.params.id, produto:updated });
});

app.delete('/api/produtos/:id', async (req: Request, res: Response) => {
  if (!await alterarProdutoFirestore(req.params.id)) return res.status(404).json({ error: 'Produto não encontrado' });
  db.deleteProduto(req.params.id);
  invalidateCache('Produto excluído');
  res.json({ success:true, id:req.params.id });
});

// -------------------------------------------------------------
// ROTA 4: Leitura de Caixas com Cache Redis (TTL 60min / 3600s), Logs e Fallback Firestore
// -------------------------------------------------------------
app.get('/api/caixas', async (req: Request, res: Response) => {
  try {
    const isRefresh = req.query.refresh === 'true';
    const ultimoId = req.query.ultimoId ? String(req.query.ultimoId) : undefined;
    const rawLimit = parseInt((req.query.limite || req.query.limit) as string, 10) || 50;
    const limite = Math.min(Math.max(1, rawLimit), 50); // Limite obrigatório (máximo 50)
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);

    await db.ensureCaixasAtualizadas(isRefresh);
    const version = db.getCaixasBaseCacheVersion();
    const redisKey = `caixas:lista_cursor:${version}:${ultimoId || 'start'}:p${page}:l${limite}`;
    const cacheKey = `${version}:caixas_cursor_${ultimoId || 'start'}_page_${page}_limit_${limite}`;

    if (!isRefresh) {
      if(!firebasePrimaryTarget()){
        const redisCached = await redisGet(redisKey);
        if (redisCached) {
          console.log('[CACHE HIT] Dados retornados do Redis.');
          return res.status(200).json(redisCached);
        }
      }

      // Fallback em memória RAM local caso o Redis não possua a chave
      const cached = myCache.get(cacheKey);
      if (cached) {
        return res.status(200).json(cached);
      }
    }

    // A legitimately empty page is not a cache miss. Never bypass the
    // recovered operational snapshot to fetch a different Firestore page.
    if(!db.getFirebaseStatus().caixasBase.ready) return res.status(503).json({erro:'Base Geral em recuperação.'});
    const resultado = db.getCaixasPaginadasCursor(ultimoId, limite);

    // 3. Salva o resultado no Redis com TTL seguro de 60 minutos (3600 segundos)
    if(!firebasePrimaryTarget())await redisSet(redisKey, resultado, DEFAULT_REDIS_TTL);
    // Também mantém no cache de memória local
    myCache.set(cacheKey, resultado, 1200);

    return res.status(200).json(resultado);
  } catch (erro) {
    console.error('Erro na rota GET /api/caixas:', erro);
    return res.status(500).json({ erro: 'Erro interno ao consultar caixas.' });
  }
});

// SSE Stream Endpoint
app.get('/api/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const clientId = `client_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const supervisorName = (req.query.name as string) || 'Supervisor Conectado';
  const supervisorEmail = (req.query.email as string) || 'supervisor@cdlog.com';

  const client: SSEClient = {
    sessionToken: readSessionCookie(req.headers.cookie),
    id: clientId,
    res,
    supervisorName,
    supervisorEmail,
    connectedAt: new Date()
  };

  sseClients.set(clientId, client);

  // Send initial connect greeting
  const welcomeMsg: SSEMessage = {
    type: 'SUPERVISOR_PRESENCE',
    payload: {
      action: 'joined',
      activeSupervisors: Array.from(sseClients.values()).map(c => ({
        name: c.supervisorName,
        email: c.supervisorEmail,
        id: c.id
      }))
    },
    sender: supervisorName,
    timestamp: new Date().toISOString()
  };
  res.write(`data: ${JSON.stringify(welcomeMsg)}\n\n`);

  // Broadcast presence to all other supervisors
  broadcastSSE('SUPERVISOR_PRESENCE', {
    action: 'joined',
    activeSupervisors: Array.from(sseClients.values()).map(c => ({
      name: c.supervisorName,
      email: c.supervisorEmail,
      id: c.id
    }))
  }, supervisorName);

  req.on('close', () => {
    sseClients.delete(clientId);
    broadcastSSE('SUPERVISOR_PRESENCE', {
      action: 'left',
      activeSupervisors: Array.from(sseClients.values()).map(c => ({
        name: c.supervisorName,
        email: c.supervisorEmail,
        id: c.id
      }))
    }, supervisorName);
  });
});

// --- AUTH & SUPERVISORES ---
app.get('/api/auth/supervisores', (req: Request, res: Response) => {
  const list = db.getSupervisores();
  const activeEmails = new Set(Array.from(sseClients.values()).map(c => c.supervisorEmail.toLowerCase()));
  const withStatus = list.map(s => {
    const sanitized = sanitizeSupervisor(s);
    return {
      ...sanitized,
      online: activeEmails.has(s.email.toLowerCase())
    };
  });
  res.json(withStatus);
});

app.post('/api/auth/verify-admin-key', (req: Request, res: Response) => {
  const key = req.body?.key;
  if (typeof key !== 'string' || !isMasterAuthorized(undefined, key)) {
    return res.status(401).json({ valid: false, error: 'Chave de administrador incorreta' });
  }
  res.json({ valid: true });
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'E-mail é obrigatório para identificação da conta' });
  }

  const cleanEmail = email.toLowerCase().trim();
  let supervisor = db.getSupervisorByEmail(cleanEmail);

  if (!supervisor) {
    return res.status(404).json({ error: 'Conta de funcionário não encontrada. Solicite o cadastro ou crie uma nova conta.' });
  }

  // Validação estrita de senha: toda conta sem exceção precisa de senha
  if (!password || typeof password !== 'string' || !password.trim()) {
    return res.status(400).json({ error: 'A senha é obrigatória para acessar esta conta. Informe a senha cadastrada.' });
  }

  const inputPass = password.trim();

  if(!recoveryGate.ready()&&(!recoveryPortalReady()||!supervisor.passwordHash||!supervisor.passwordSalt))return res.status(503).json({error:'Conta não disponível para autenticação provisória.'});
  // Tratamento da conta master do Felipe
  const isFelipe = supervisor.id === 'sup_admin_felipe' || cleanEmail === MASTER_ADMIN_EMAIL;
  if (isFelipe) {
    if (!supervisor.passwordHash && FELIPE_DEFAULT_PASSWORD && inputPass === FELIPE_DEFAULT_PASSWORD) {
      if (!supervisor.passwordHash) {
        await db.updateSupervisorPassword(supervisor.id, FELIPE_DEFAULT_PASSWORD);
        supervisor = db.getSupervisorByEmail(cleanEmail) || supervisor;
      }
    } else {
      const isValid = verifyPassword(inputPass, supervisor.passwordHash, supervisor.passwordSalt);
      if (!isValid) {
        return res.status(401).json({ error: 'Senha incorreta para a conta de Felipe Petra. Digite a senha correta.' });
      }
    }
  } else {
    // Funcionário comum
    if (!supervisor.passwordHash) {
      return res.status(403).json({error:'Conta sem senha cadastrada. Solicite recuperação autorizada.'});
    } else {
      const isValid = verifyPassword(inputPass, supervisor.passwordHash, supervisor.passwordSalt);
      if (!isValid) {
        return res.status(401).json({ error: 'Senha incorreta para este perfil de funcionário.' });
      }
    }
  }

  await security.issue(req, res, supervisor);
  const sanitized = sanitizeSupervisor(supervisor);
  res.json({
    success: true,
    supervisor: {
      ...sanitized,
      online: true
    }
  });
});

app.post('/api/auth/unlock-session', async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'E-mail do colaborador é obrigatório para validação da sessão.' });
  }
  if (!password || typeof password !== 'string' || !password.trim()) {
    return res.status(400).json({ error: 'Digite a senha da conta para desbloquear a sessão.' });
  }

  const cleanEmail = email.toLowerCase().trim();
  let supervisor = db.getSupervisorByEmail(cleanEmail);
  if (!supervisor) {
    return res.status(404).json({ error: 'Colaborador não encontrado no sistema.' });
  }

  const inputPass = password.trim();

  // Regra 6: NÃO permitir a Master Key como substituta da senha da conta!
  // Apenas a senha real cadastrada do colaborador é aceita.
  const isFelipe = supervisor.id === 'sup_admin_felipe' || cleanEmail === MASTER_ADMIN_EMAIL;
  let isValid = false;

  if (isFelipe) {
    if (!supervisor.passwordHash && FELIPE_DEFAULT_PASSWORD && inputPass === FELIPE_DEFAULT_PASSWORD) {
      isValid = true;
    } else if (supervisor.passwordHash && supervisor.passwordSalt) {
      isValid = verifyPassword(inputPass, supervisor.passwordHash, supervisor.passwordSalt);
    }
  } else {
    if (!supervisor.passwordHash) {
      return res.status(403).json({error:'Conta sem senha cadastrada. Solicite recuperação autorizada.'});
    } else {
      isValid = verifyPassword(inputPass, supervisor.passwordHash, supervisor.passwordSalt);
    }
  }

  if (!isValid) {
    return res.status(401).json({ error: 'Senha incorreta para a conta atual. Digite a senha cadastrada para continuar.' });
  }

  await security.issue(req, res, supervisor);
  const sanitized = sanitizeSupervisor(supervisor);
  res.json({
    success: true,
    message: 'Sessão desbloqueada e renovada com sucesso!',
    supervisor: {
      ...sanitized,
      online: true
    },
    unlockedAt: Date.now()
  });
});

const pendingSupervisorRegisters = new Set<string>();

app.post('/api/auth/register', async (req: Request, res: Response) => {
  const { 
    name, 
    email, 
    cargo, 
    turno, 
    role, 
    avatarColor, 
    password, 
    confirmPassword, 
    requesterEmail, 
    adminKey 
  } = req.body;

  if (!name || !email) {
    return res.status(400).json({ error: 'Nome e e-mail são obrigatórios' });
  }

  const cleanEmail = email.toLowerCase().trim();

  // Proteção contra múltiplos cliques simultâneos
  if (pendingSupervisorRegisters.has(cleanEmail)) {
    return res.status(409).json({ error: 'Operação de cadastro em andamento. Aguarde a conclusão.' });
  }

  // Validação obrigatória da senha
  if (!password || typeof password !== 'string' || password.trim().length < 4) {
    return res.status(400).json({ error: 'A criação de senha é obrigatória (mínimo de 4 caracteres).' });
  }

  if (password.trim() !== (confirmPassword || '').trim()) {
    return res.status(400).json({ error: 'A confirmação de senha não confere com a senha informada.' });
  }

  const existing = db.getSupervisorByEmail(cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'Já existe um perfil cadastrado com este e-mail.' });
  }

  pendingSupervisorRegisters.add(cleanEmail);
  try {

  // Validação de segurança no Backend para Funções de Nível Superior
  const requestedCargo = (cargo || 'Supervisor de Logística').trim();
  const requestedRole = (role || 'supervisor') as Supervisor['role'];
  const wantsSuperior = isSuperiorRole(requestedCargo, requestedRole);

  const isMaster = cleanEmail === MASTER_ADMIN_EMAIL;

  if (wantsSuperior && !isMaster) {
    const isAuthorized = isMasterAuthorized(requesterEmail, adminKey);
    if (!isAuthorized) {
      return res.status(403).json({ 
        error: 'Apenas o Gestor Logístico (Felipe Petra) ou a chave mestra de autorização pode atribuir funções de nível superior (Gestor Logístico / Administrador Geral).' 
      });
    }
  }

  const colors = ['#f59e0b', '#10b981', '#6366f1', '#ec4899', '#06b6d4', '#84cc16', '#8b5cf6', '#14b8a6'];
  const finalColor = avatarColor || colors[Math.floor(Math.random() * colors.length)];

  const { hash, salt } = hashPassword(password.trim());

  const newSupervisor = await db.addSupervisor({
    id: isMaster ? 'sup_admin_felipe' : `sup_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: name.trim(),
    email: cleanEmail,
    cargo: isMaster ? 'Gestor Logístico' : requestedCargo,
    turno: turno || 'Manhã',
    avatarColor: finalColor,
    role: isMaster ? 'administrador' : requestedRole,
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: new Date().toISOString()
  });

  const sanitized = sanitizeSupervisor(newSupervisor);
  broadcastSSE('SUPERVISOR_CREATED', sanitized, name.trim());
  res.status(201).json(sanitized);
  } finally {
    pendingSupervisorRegisters.delete(cleanEmail);
  }
});

app.put('/api/auth/supervisores/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { 
    name, 
    email, 
    cargo, 
    turno, 
    role, 
    avatarColor, 
    requesterEmail, 
    adminKey 
  } = req.body;

  const existing = db.getSupervisorById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Supervisor não encontrado' });
  }

  const isTargetFelipe = existing.id === 'sup_admin_felipe' || existing.email.toLowerCase() === MASTER_ADMIN_EMAIL;

  // Verificação de permissões do solicitante
  const isMaster = isMasterAuthorized(requesterEmail, adminKey);
  const isSelf = requesterEmail && requesterEmail.toLowerCase().trim() === existing.email.toLowerCase();
  const requester = requesterEmail ? db.getSupervisorByEmail(requesterEmail.toLowerCase().trim()) : null;

  if (!isMaster) {
    if (!isSelf) {
      if (!canEditUser(requester, existing, adminKey)) {
        return res.status(403).json({ 
          error: 'Você não possui nível hierárquico suficiente para alterar dados de outros colaboradores. Apenas a liderança autorizada ou autorização administrativa master podem realizar esta operação.' 
        });
      }
    } else {
      // O próprio colaborador não pode alterar sua própria função, cargo ou permissões se não tiver nível de gestão
      if ((cargo !== undefined && cargo.trim() !== existing.cargo) || (role !== undefined && role !== existing.role)) {
        return res.status(403).json({ 
          error: 'Funcionários comuns não podem alterar a própria função, cargo ou permissões hierárquicas. Solicite a alteração ao Gestor Logístico.' 
        });
      }
      if (name !== undefined && name.trim() !== existing.name) {
        const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;
        if (reqLevel < 2) {
          return res.status(403).json({ 
            error: 'A alteração de dados cadastrais como nome exige autorização da liderança ou chave administrativa.' 
          });
        }
      }
    }
  }

  // Validação de mudança de funções de nível superior
  if (cargo !== undefined || role !== undefined) {
    const nextCargo = cargo !== undefined ? cargo.trim() : existing.cargo;
    const nextRole = role !== undefined ? role : existing.role;

    if (isSuperiorRole(nextCargo, nextRole)) {
      if (!isMaster) {
        return res.status(403).json({ 
          error: 'Apenas o Gestor Logístico (Felipe Petra) ou chave de autorização pode atribuir funções de nível superior.' 
        });
      }
    }
  }

  // Felipe nunca pode perder o cargo de Gestor Logístico ou papel de administrador
  if (isTargetFelipe) {
    if (role !== undefined && role !== 'administrador') {
      return res.status(400).json({ error: 'A conta de Felipe Petra não pode ter privilégios administrativos reduzidos.' });
    }
  }

  if (email !== undefined && (typeof email !== 'string' || !email.trim())) {
    return res.status(400).json({ error: 'E-mail inválido.' });
  }
  if (email?.toLowerCase().trim() === MASTER_ADMIN_EMAIL && !isTargetFelipe) {
    return res.status(403).json({ error: 'Este endereço é reservado à conta principal.' });
  }

  // If email is changed, check uniqueness
  if (email && email.toLowerCase().trim() !== existing.email.toLowerCase()) {
    const duplicate = db.getSupervisorByEmail(email);
    if (duplicate && duplicate.id !== id) {
      return res.status(400).json({ error: 'Já existe outro funcionário cadastrado com este e-mail' });
    }
  }

  const updates: Partial<Supervisor> = {};
  if (name !== undefined) updates.name = name.trim();
  if (email !== undefined) updates.email = email.toLowerCase().trim();
  if (cargo !== undefined) updates.cargo = cargo.trim();
  if (turno !== undefined) updates.turno = turno;
  if (role !== undefined) updates.role = role;
  if (avatarColor !== undefined) updates.avatarColor = avatarColor;

  const updated = await db.updateSupervisor(id, updates);
  if (!updated) {
    return res.status(404).json({ error: 'Erro ao atualizar dados do funcionário' });
  }

  const sanitized = sanitizeSupervisor(updated);
  broadcastSSE('SUPERVISOR_UPDATED', sanitized, updated.name);
  res.json(sanitized);
});

app.delete('/api/auth/supervisores/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const requesterEmail = (req.query.requesterEmail as string) || (req.body?.requesterEmail as string);
  const adminKey = (req.query.adminKey as string) || (req.body?.adminKey as string);

  const existing = db.getSupervisorById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Supervisor não encontrado' });
  }

  if (existing.id === 'sup_admin_felipe' || existing.email.toLowerCase() === MASTER_ADMIN_EMAIL) {
    return res.status(403).json({ error: 'A conta principal de Felipe Petra não pode ser excluída do sistema.' });
  }

  const isMaster = isMasterAuthorized(requesterEmail, adminKey);
  if (!isMaster) {
    return res.status(403).json({ error: 'Apenas o Gestor Logístico ou chave de autorização pode excluir perfis.' });
  }

  const result = await db.deleteSupervisor(id);
  if (!result.success) {
    return res.status(400).json({ error: result.error || 'Erro ao excluir supervisor' });
  }

  broadcastSSE('SUPERVISOR_DELETED', { id, name: existing.name, email: existing.email }, existing.name);
  res.json({ success: true, id, name: existing.name });
});

app.post('/api/auth/change-password', async (req: Request, res: Response) => {
  const { 
    email, 
    currentPassword, 
    newPassword, 
    confirmNewPassword, 
    requesterEmail, 
    adminKey 
  } = req.body;

  if (!email) {
    return res.status(400).json({ error: 'E-mail do funcionário é obrigatório.' });
  }

  const cleanEmail = email.toLowerCase().trim();
  const supervisor = db.getSupervisorByEmail(cleanEmail);
  if (!supervisor) {
    return res.status(404).json({ error: 'Funcionário não encontrado.' });
  }

  if (!newPassword || typeof newPassword !== 'string' || newPassword.trim().length < 4) {
    return res.status(400).json({ error: 'A nova senha deve possuir pelo menos 4 caracteres.' });
  }

  if (newPassword.trim() !== (confirmNewPassword || '').trim()) {
    return res.status(400).json({ error: 'A confirmação da nova senha não confere.' });
  }

  const isMaster = isMasterAuthorized(requesterEmail, adminKey);
  const isSelf = requesterEmail && requesterEmail.toLowerCase().trim() === cleanEmail;

  if (!isMaster && !isSelf) {
    return res.status(403).json({ error: 'Você não possui permissão para alterar a senha de outro funcionário.' });
  }

  // Se for o próprio funcionário alterando sua senha, valida a senha atual obrigatoriamente
  if (isSelf && !isMaster) {
    if (!currentPassword) {
      return res.status(400).json({ error: 'Informe sua senha atual para autorizar a alteração.' });
    }
    const isValid = verifyPassword(currentPassword.trim(), supervisor.passwordHash, supervisor.passwordSalt);
    if (!isValid) {
      return res.status(401).json({ error: 'A senha atual informada está incorreta.' });
    }
  }

  const updated = await db.updateSupervisorPassword(supervisor.id, newPassword.trim());
  if (!updated) {
    return res.status(500).json({ error: 'Falha ao atualizar a senha no banco de dados.' });
  }

  res.json({ success: true, message: 'Senha alterada com sucesso!' });
});

app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  const { 
    email, 
    adminKey, 
    newPassword, 
    confirmNewPassword 
  } = req.body;

  if (!email) {
    return res.status(400).json({ error: 'E-mail do funcionário é obrigatório.' });
  }

  const cleanEmail = email.toLowerCase().trim();
  const supervisor = db.getSupervisorByEmail(cleanEmail);
  if (!supervisor) {
    return res.status(404).json({ error: 'Funcionário não encontrado no sistema.' });
  }

  // Validação segura de autorização (exige a chave de autorização administrativa configurada pela gestão)
  if (!adminKey || adminKey.trim() !== ADMIN_MASTER_KEY) {
    return res.status(403).json({ 
      error: 'Validação de autorização falhou. A recuperação de senha requer a Chave de Autorização Administrativa (configurada pela gestão) fornecida pela gestão.' 
    });
  }

  if (!newPassword || typeof newPassword !== 'string' || newPassword.trim().length < 4) {
    return res.status(400).json({ error: 'A nova senha deve possuir pelo menos 4 caracteres.' });
  }

  if (newPassword.trim() !== (confirmNewPassword || '').trim()) {
    return res.status(400).json({ error: 'A confirmação da nova senha não confere.' });
  }

  const updated = await db.updateSupervisorPassword(supervisor.id, newPassword.trim());
  if (!updated) {
    return res.status(500).json({ error: 'Falha ao gravar nova senha no banco de dados.' });
  }

  res.json({ 
    success: true, 
    message: 'Senha redefinida com sucesso no banco de dados! Você já pode entrar com sua nova senha.' 
  });
});

app.post('/api/auth/reset-to-only-felipe', async (req: Request, res: Response) => {
  try {
    const adminKey = req.body?.adminKey;
    if (!adminKey || adminKey.trim() !== ADMIN_MASTER_KEY) {
      return res.status(403).json({ error: 'Chave de autorização master necessária.' });
    }
    const felipe = await db.resetSupervisoresToOnlyFelipe();
    const sanitized = sanitizeSupervisor(felipe);
    broadcastSSE('SUPERVISORS_RESET', [sanitized], 'Felipe Petra');
    res.json({ success: true, supervisor: sanitized, supervisores: [sanitized] });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Erro ao redefinir contas' });
  }
});

// --- LANÇAMENTOS ---
app.get('/api/lancamentos/resumo', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const now=new Date(),key='stats_launch_summary_'+getSaoPauloDateStr(now.getTime());
  let result=myCache.get<ReturnType<typeof summarizeLaunches>>(key);
  if(!result){result=summarizeLaunches(db.getLancamentos(),now);myCache.set(key,result,60);}
  res.json({...result,atualizadoEm:now.toISOString()});
});

app.get('/api/lancamentos', (req: Request, res: Response) => {
  const isRefresh = req.query.refresh === 'true';
  const { startDate, endDate, separadorId, search, limit: qLimit, page: qPage, all } = req.query;

  const limitNum = Math.min(Math.max(1, parseInt(qLimit as string, 10) || 50), 50);
  const pageNum = Math.max(1, parseInt(qPage as string, 10) || 1);

  const cacheKey = `lancamentos_page_${pageNum}_limit_${limitNum}_search_${search || 'none'}_sep_${separadorId || 'none'}_start_${startDate || 'none'}_end_${endDate || 'none'}_all_${all || 'false'}`;

  if (!isRefresh) {
    const cached = myCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
  }

  let list = db.getLancamentos();

  if (startDate) {
    const start = new Date(startDate as string).getTime();
    list = list.filter(l => new Date(l.data).getTime() >= start);
  }

  if (endDate) {
    const end = new Date(endDate as string).getTime();
    list = list.filter(l => new Date(l.data).getTime() <= end);
  }

  if (separadorId) {
    list = list.filter(l => l.separador_id === separadorId);
  }

  if (search) {
    const term = (search as string).toLowerCase().trim();
    list = list.filter(l => 
      l.caixa.toLowerCase().includes(term) ||
      l.pedido.toLowerCase().includes(term) ||
      l.separador_nome.toLowerCase().includes(term) ||
      l.autor.toLowerCase().includes(term)
    );
  }

  // Se all === 'true' (ex: exportação de relatório completo), retorna a lista inteira.
  // Caso contrário, aplica limite estrito de no máximo 50 registros por página.
  if (all !== 'true') {
    const startIndex = (pageNum - 1) * limitNum;
    list = list.slice(startIndex, startIndex + limitNum);
  }

  myCache.set(cacheKey, list, 1200);
  res.json(list);
});

app.post('/api/lancamentos', async (req: Request, res: Response) => {
  const { separador_id, caixa, pedido, itens, autor, autor_email, data, observacoes, confirmacaoId } = req.body;

  if (!separador_id || !caixa) {
    return res.status(400).json({ error: 'Separador e Caixa são obrigatórios' });
  }

  try {
    const result = await db.addLancamento({
      separador_id,
      caixa,
      pedido,
      itens,
      autor: autor || 'Supervisor',
      autor_email: autor_email || 'supervisor@cdlog.com',
      data,
      observacoes
    }, confirmacaoId);
    if (result.replayed) return res.status(201).json(result);

    invalidateCache('Novo lançamento inserido','launches');

    // Real-time broadcast to all connected supervisors
    broadcastSSE('LANCAMENTO_CREATED', {
      lancamento: result.lancamento,
      warning: result.isDuplicateWarning ? `Caixa ${caixa} já havia sido lançada ${result.previousLaunchCount}x antes` : null
    }, autor || 'Supervisor');

    // Envio seguro em segundo plano para o SharePoint / Power Automate
    const nowLocal = new Date();
    sharePointService.enqueue({
      tipo_evento: 'LANCAMENTO_EXPEDICAO',
      data: result.lancamento.data.split('T')[0],
      hora: nowLocal.toLocaleTimeString('pt-BR'),
      colaborador: result.lancamento.separador_nome,
      caixa: result.lancamento.caixa,
      pedido: result.lancamento.pedido,
      itens: result.lancamento.itens,
      observacao: result.lancamento.observacoes,
      supervisor: autor || 'Supervisor',
      timestamp: result.lancamento.data
    });

    res.status(201).json(result);
  } catch (err: any) {
    const status = err.statusCode || 500;
    res.status(status).json({ 
      error: err.message || 'Erro ao registrar lançamento',
      isDuplicateBlocked: Boolean(err.duplicateOf),
      duplicateOf: err.duplicateOf
    });
  }
});

// Batch Lancamentos for multiple beeped picklists at once
app.post('/api/lancamentos/batch', async (req: Request, res: Response) => {
  const { entries, autor, autor_email, confirmacaoId } = req.body;
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'Nenhum lançamento fornecido para o lote' });
  }

  try {
    const formattedEntries = entries.map(e => ({
      ...e,
      autor: autor || 'Supervisor',
      autor_email: autor_email || 'supervisor@cdlog.com'
    }));

    const result = await db.bulkAddLancamentos(formattedEntries, confirmacaoId);
    if (result.replayed || result.totalInserted === 0) return res.status(201).json(result);

    invalidateCache(`Lote de ${result.totalInserted} lançamentos inserido`,'launches');

    // Broadcast batch to all supervisors
    broadcastSSE('LANCAMENTOS_BATCH_CREATED', {
      lancamentos: result.lancamentos,
      count: result.totalInserted,
      duplicatesRejected: result.duplicatesCount,
      rejectedDuplicates: result.rejectedDuplicates
    }, autor || 'Supervisor');

    // Enqueue each to SharePoint if enabled
    const nowLocal = new Date();
    result.lancamentos.forEach(l => {
      sharePointService.enqueue({
        tipo_evento: 'LANCAMENTO_EXPEDICAO',
        data: l.data.split('T')[0],
        hora: nowLocal.toLocaleTimeString('pt-BR'),
        colaborador: l.separador_nome,
        caixa: l.caixa,
        pedido: l.pedido,
        itens: l.itens,
        observacao: l.observacoes,
        supervisor: autor || 'Supervisor',
        timestamp: l.data
      });
    });

    res.status(201).json(result);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message || 'Erro ao registrar lote de lançamentos' });
  }
});

// Existing security middleware requires hierarchy level 3 for /admin.
app.get('/api/admin/picking/status',(req:Request,res:Response)=>{
  const user=req.authenticatedUser;
  if(!user||getHierarchyLevel(user.cargo,user.role,user.email)<3)return res.status(403).json({error:'Consulta restrita à gestão superior.'});
  try{return res.json(db.getPickingReconciliationStatus());}catch{return res.status(503).json({error:'Histórico indisponível para conferência.'});}
});
app.post('/api/admin/picking/check-base',async(req:Request,res:Response)=>{
  const user=req.authenticatedUser;
  if(!user||getHierarchyLevel(user.cargo,user.role,user.email)<3)return res.status(403).json({error:'Consulta restrita à gestão superior.'});
  try{return res.json(await db.conferirBasePicking(req.body?.rows));}catch(error:any){return res.status(error.statusCode||503).json({error:error.statusCode?error.message:'Consulta da Base Geral indisponível; nenhum lançamento foi alterado.'});}
});
app.post('/api/admin/picking/import',async(req:Request,res:Response)=>{
  const user=req.authenticatedUser;
  if(!user||getHierarchyLevel(user.cargo,user.role,user.email)<3)return res.status(403).json({error:'Importação restrita à gestão superior.'});
  try{
    const result=await db.importarPickingAdministrativo(req.body,{name:user.name,email:user.email});
    // A reconciliation or replay did not change any operational records.
    if(!result.replayed&&(result.totalInserted>0||result.totalUpdated>0)){
      invalidateCache('Importação administrativa de picking','launches');
      if(result.totalInserted>0)broadcastSSE('LANCAMENTOS_BATCH_CREATED',{lancamentos:result.lancamentos,count:result.totalInserted,duplicatesRejected:result.duplicatesCount,administrativePicking:true},user.name);
      for(const lancamento of result.atualizados||[])broadcastSSE('LANCAMENTO_UPDATED',{lancamento},user.name);
    }
    return res.status(201).json(result);
  }catch(error:any){
    const status=error.statusCode||503;
    const message=error.statusCode?error.message:'Importação não confirmada; repita a mesma lista para conferir.';
    const caixa=typeof message==='string'?message.match(/\b\d{10}\b/)?.[0]:undefined;
    const reason=String(message).startsWith('Caixa sem correspondência')?'base-ausente':String(message).startsWith('Consulta à fonte')?'base-indisponivel':String(message).startsWith('Quantidade ou identificação')?'base-invalida':String(message).startsWith('Caixa/pedido divergente')?'base-divergente':String(message).startsWith('Lançamento existente divergente')?'historico-divergente':'outra-validacao';
    console.warn('[Picking] Importação recusada:',JSON.stringify({status,reason,...(caixa?{caixa}:{})}));
    return res.status(status).json({error:message,...(Array.isArray(error.pendencias)?{pendencias:error.pendencias}:{})});
  }
});

app.put('/api/lancamentos/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
  const { id } = req.params;
  const updated = await db.updateLancamento(id, req.body);
  if (!updated) {
    return res.status(404).json({ error: 'Lançamento não encontrado' });
  }

  invalidateCache(`Lançamento ${id} atualizado`,'launches');
  broadcastSSE('LANCAMENTO_UPDATED', { lancamento: updated }, req.body.autor || 'Supervisor');
  res.json(updated);
  } catch (error) { next(error); }
});

app.post('/api/lancamentos/bulk-delete', async (req: Request, res: Response) => {
  const { ids, autor } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Nenhum ID fornecido para exclusão' });
  }

  const result = await db.bulkDeleteLancamentos(ids);
  invalidateCache(`${result.deletedCount} lançamentos excluídos em lote`,'launches');
  
  // Broadcast to all supervisors
  broadcastSSE('LANCAMENTOS_BULK_DELETED', {
    ids: result.deletedIds,
    count: result.deletedCount
  }, autor || 'Supervisor');

  res.json({ success: true, ...result });
});

app.post('/api/lancamentos/bulk-update', async (req: Request, res: Response, next: NextFunction) => {
  try {
  const { ids, updates, autor } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Nenhum ID fornecido para atualização' });
  }

  const result = await db.bulkUpdateLancamentos(ids, updates || {});
  invalidateCache(`${result.updatedCount} lançamentos atualizados em lote`,'launches');
  
  // Broadcast to all supervisors
  broadcastSSE('LANCAMENTOS_BULK_UPDATED', {
    updated: result.updated,
    count: result.updatedCount
  }, autor || 'Supervisor');

  res.json({ success: true, ...result });
  } catch (error) { next(error); }
});

app.delete('/api/lancamentos/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const success = await db.deleteLancamento(id);
  if (!success) {
    return res.status(404).json({ error: 'Lançamento não encontrado' });
  }

  invalidateCache(`Lançamento ${id} excluído`,'launches');
  broadcastSSE('LANCAMENTO_DELETED', { id }, req.authenticatedUser?.name || 'Supervisor');
  res.json({ success: true, id });
});

// --- CAIXAS BASE ---
// Mantém as rotas existentes e centraliza a verificação leve de atualização.
app.use(['/api/caixas_base', '/api/caixas_base_stats', '/api/caixas_base_check', '/api/caixas_base_export'], async (req, res, next) => {
  try {
    await db.ensureCaixasAtualizadas(req.query.refresh === 'true');
    res.setHeader('Cache-Control', 'no-store');
    next();
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Não foi possível atualizar a Base Geral.' });
  }
});
// Suporta Cache Redis (chave caixas:lista na listagem inicial, TTL 600s), com fallback transparente
app.get('/api/caixas_base', async (req: Request, res: Response) => {
  try {
    const isRefresh = req.query.refresh === 'true';
    const { search, limit, offset, page, pageSize, all } = req.query;

    const rawLim = limit !== undefined 
      ? (parseInt(limit as string, 10) || 50) 
      : (pageSize !== undefined ? (parseInt(pageSize as string, 10) || 50) : 50);
    // Trava rígida de segurança: limite forçado a no máximo 50 registros (impede requisições de 300 itens)
    const lim = Math.min(Math.max(1, rawLim), 50);

    let off = 0;
    if (offset !== undefined) {
      off = parseInt(offset as string, 10) || 0;
    } else if (page !== undefined) {
      const p = Math.max(1, parseInt(page as string, 10) || 1);
      off = (p - 1) * lim;
    }
    const currPage = Math.floor(off / lim) + 1;

    // O middleware já sincronizou a base; refresh também ignora o cache da página.
    const cacheVersion = db.getCaixasBaseCacheVersion();
    const cacheKey = `${cacheVersion}:` + (all === 'true'
      ? `caixas_base_all_search_${search || 'none'}`
      : `caixas_base_page_${currPage}_limit_${lim}_offset_${off}_search_${search || 'none'}`);

    // A versão já foi conferida pelo middleware; reaproveita a memória antes da rede.
    if (!isRefresh && all !== 'true') {
      let cachedPayload: any = myCache.get(cacheKey);
      if (cachedPayload && cacheVersion === db.getCaixasBaseCacheVersion()) {
        // Sincroniza sempre os totais com o banco de dados autoritativo em tempo real
        const currentStats = db.getCaixasBaseStats();
        cachedPayload.totalBase = currentStats.total;
        cachedPayload.totalSeparadas = currentStats.totalSeparadas;
        cachedPayload.totalPendentes = currentStats.totalPendentes;
        if (!search || !String(search).trim()) {
          cachedPayload.total = currentStats.total;
          cachedPayload.totalPages = Math.max(1, Math.ceil(currentStats.total / lim));
        }
        return res.json(cachedPayload);
      }
    }

    // Resultados vazios também usam o cache por versão; não repetem consultas a cada atualização da tela.
    // Uma busca exata ausente em memória consulta a nuvem antes de retornar vazio.
    const searchTerm = typeof search === 'string' ? search.trim() : '';
    if (/^\d{9,10}$/.test(searchTerm) && db.getCaixasBasePaginated({ search: searchTerm, limit: 1 }).total === 0) {
      await db.findCaixaByCode(searchTerm);
    }
    // Se explicitamente solicitado todos os registros (ex: exportação bruta)
    if (all === 'true') {
      let list = db.getCaixasBase();
      if (search) {
        const term = (search as string).toLowerCase().trim();
        list = list.filter(c => 
          c.caixa.toLowerCase().includes(term) ||
          c.pedido.toLowerCase().includes(term) ||
          (c.cep_entrega && c.cep_entrega.toLowerCase().includes(term)) ||
          (c.rota && c.rota.toLowerCase().includes(term))
        );
      }
      const stats = db.getCaixasBaseStats();
      const result = {
        total: list.length,
        totalBase: stats.total,
        totalSeparadas: stats.totalSeparadas,
        totalPendentes: stats.totalPendentes,
        data: list
      };
      // A full export is explicit; never duplicate it in both caches.
      return res.json(result);
    }

    const result = db.getCaixasBasePaginated({
      search: search ? (search as string) : undefined,
      limit: lim,
      offset: off
    });

    // Derived pages stay bounded in RAM; canonical Redis data is already durable.
    myCache.set(cacheKey, result, DEFAULT_REDIS_TTL);
    res.json(result);
  } catch (err: any) {
    console.error('Erro ao consultar Base Geral:', err);
    res.status(503).json({ error: 'Não foi possível consultar a Base Geral. Tente novamente.' });
  }
});

app.get('/api/caixas_base_stats', (req: Request, res: Response) => {
  res.json(db.getCaixasBaseStats());
});

app.get('/api/stats/firestore', async (req: Request, res: Response) => {
  try {
    const { getFirestoreAggregateStats } = await import('./server/firebase');
    const stats = await getFirestoreAggregateStats();
    res.json(stats);
  } catch (err: any) {
    res.status(503).json({ error: 'Contagens do Firestore indisponíveis. Tente novamente mais tarde.' });
  }
});

app.post('/api/caixas_base_check', (req: Request, res: Response) => {
  const { caixas } = req.body;
  if (!Array.isArray(caixas)) return res.json({ existing: [] });
  const baseMap = new Set(db.getCaixasBase().map(c => c.caixa.trim().toUpperCase()));
  const existing = caixas.filter(c => baseMap.has(String(c).trim().toUpperCase()));
  res.json({ existing });
});

app.get('/api/caixas_base_export', (req: Request, res: Response) => {
  const { format = 'xlsx', search } = req.query;
  let list = db.getCaixasBase();
  if (search) {
    const term = (search as string).toLowerCase().trim();
    list = list.filter(c => 
      c.caixa.toLowerCase().includes(term) ||
      c.pedido.toLowerCase().includes(term) ||
      (c.cep_entrega && c.cep_entrega.toLowerCase().includes(term)) ||
      (c.rota && c.rota.toLowerCase().includes(term))
    );
  }

  const launchedBoxesSet = new Set(db.getLancamentos().map(l => l.caixa.trim().toUpperCase()));
  const rows = list.map((c, i) => ({
    'Nº': i + 1,
    'Caixa': c.caixa,
    'Pedido': c.pedido,
    'Itens': c.itens,
    'Data Captação': c.data_captacao,
    'Cep entrega': c.cep_entrega || '',
    'Rota': c.rota || '',
    'Status': launchedBoxesSet.has(c.caixa.trim().toUpperCase()) ? 'Separada (Lançada)' : 'Pendente'
  }));

  if (format === 'csv') {
    const headers = ['Nº', 'Caixa', 'Pedido', 'Itens', 'Data Captação', 'Cep entrega', 'Rota', 'Status'];
    const csvContent = [
      headers.join(';'),
      ...rows.map(r => [
        r['Nº'],
        `"${r['Caixa']}"`,
        `"${r['Pedido']}"`,
        r['Itens'],
        `"${r['Data Captação']}"`,
        `"${r['Cep entrega']}"`,
        `"${r['Rota']}"`,
        `"${r['Status']}"`
      ].join(';'))
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="base_geral_caixas.csv"');
    return res.send('\uFEFF' + csvContent);
  }

  const wb = xlsx.utils.book_new();
  const ws = xlsx.utils.json_to_sheet(rows);
  xlsx.utils.book_append_sheet(wb, ws, 'Base Geral de Caixas');
  const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="base_geral_caixas.xlsx"');
  res.send(buffer);
});

app.get('/api/caixas_base/:caixa', async (req: Request, res: Response) => {
  try {
    const { caixa } = req.params;
    const found = await db.findCaixaByCode(caixa);
    if (!found) {
      return res.status(404).json({ error: 'Caixa não encontrada na Base Geral' });
    }

    // Also check previous launches for this box
    const previousLaunches = db.getLancamentosByCaixa(caixa);

    res.json({
      caixa: found,
      jaLancada: previousLaunches.length > 0,
      historicoLancamentos: previousLaunches
    });
  } catch (err: any) {
    console.error('Erro ao localizar caixa:', err);
    res.status(503).json({ error: 'Consulta da caixa indisponível. Tente novamente antes de registrar como avulsa.' });
  }
});

app.post('/api/caixas_base', async (req: Request, res: Response) => {
  try {
    const { caixa, pedido, itens, data_captacao, cep_entrega, rota } = req.body;
    if (!caixa || !pedido) {
      return res.status(400).json({ error: 'Caixa e Pedido são obrigatórios' });
    }

    const quantidade=positiveMaterials(itens);
    if(quantidade===null)return res.status(400).json({error:'Informe a quantidade real de materiais (inteiro positivo).'});
    const result = await db.upsertCaixa({
      caixa,
      pedido,
      itens: quantidade,
      data_captacao: data_captacao == null || data_captacao === '' ? undefined : data_captacao,
      cep_entrega: cep_entrega || undefined,
      rota: rota || undefined
    },req.authenticatedUser!.id);

    // Atualização cirúrgica no Redis sem apagar caixas:lista
    if(!redisPrimary&&!firebasePrimaryTarget())await updateRedisCaixa(result.caixa);
    broadcastSSE('CAIXA_UPDATED', result.caixa, 'Supervisor');
    invalidateCache(`Caixa base ${caixa} gravada`);
    res.status(201).json(result);
  } catch (err: any) {
    console.error('Falha ao persistir caixa:',{code:err?.code||'unavailable'});
    res.status([400,409,413].includes(err?.statusCode)?err.statusCode:503).json({ error: err?.statusCode?err.message:'A gravação durável da caixa não foi confirmada. Confira antes de repetir.' });
  }
});

const handleImportCaixas = async (req: Request, res: Response) => {
  const { rows, autor } = req.body;
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'Nenhuma linha válida fornecida para importação' });
  }

  if(rows.some(row=>!row||positiveMaterials(row.itens)===null))return res.status(400).json({error:'Existem caixas sem quantidade válida de materiais. Corrija a planilha antes de importar.'});
  try {
    const {changedCaixas,...stats} = await db.bulkUpsertCaixas(rows,req.authenticatedUser!.id);
    if(changedCaixas.length){
      if(!redisPrimary&&!firebasePrimaryTarget())await updateRedisCaixasLote(changedCaixas);
      invalidateCache(`Importação de planilhas concluída: ${changedCaixas.length} registros alterados`);
      broadcastSSE('BASE_IMPORTED', { stats, count: changedCaixas.length }, autor || 'Supervisor');
    }
    res.json({ success: true, ...stats });
  } catch (err: any) {
    console.error('Erro na importação e persistência de caixas:',{code:err?.code||'unavailable'});
    res.status([400,409,413].includes(err?.statusCode)?err.statusCode:503).json({ error: err?.statusCode?err.message:'Importação não confirmada pela fonte durável. Confira a base antes de repetir.' });
  }
};

app.post('/api/caixas_base/import', handleImportCaixas);
app.post('/api/importar', handleImportCaixas);
app.post('/api/import', handleImportCaixas);

app.delete('/api/caixas_base/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const success = await db.deleteCaixa(id);
    if (!success) return res.status(404).json({ error: 'Caixa não encontrada' });
      invalidateCache(`Caixa ${id} excluída`);
    broadcastSSE('CAIXA_DELETED', { id });
    res.json({ success: true });
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Exclusão não confirmada.' });
  }
});

app.delete('/api/caixas_base', async (req: Request, res: Response) => {
  try {
    await db.clearAllCaixas();
    if(!firebasePrimaryTarget())await redisSet('caixas:lista', { total: 0, totalBase: 0, totalSeparadas: 0, totalPendentes: 0, data: [], caixas: [] }, DEFAULT_REDIS_TTL);
    invalidateCache('Base geral de caixas limpa');
    broadcastSSE('BASE_IMPORTED', { action: 'cleared' }, 'Supervisor');
    res.json({ success: true, message: 'Base geral limpa com sucesso' });
  } catch (error: any) {
    res.status(503).json({ error: error?.message || 'Limpeza não confirmada.' });
  }
});

// Endpoint de Diagnóstico e Monitoramento de Cache (Redis + Local)
app.get('/api/admin/resources', (_req,res)=>res.json(resourceBudget.snapshot()));

app.get('/api/cache/status', async (req: Request, res: Response) => {
  if(firebasePrimaryTarget()){
    res.json({status:'ok',primary:'Firestore',redis:{connected:false,configured:false,keyCaixasListaCached:false,ttlSeconds:0},memory:{connected:true}});
    return;
  }
  const isRedisUp = isRedisAvailable();
  let redisHasLista = false;
  if (isRedisUp) {
    try {
      const data = await redisGet('caixas:lista');
      redisHasLista = Boolean(data);
    } catch {
      redisHasLista = false;
    }
  }

  res.json({
    status: 'ok',
    redis: {
      connected: isRedisUp,
      configured: Boolean(process.env.REDIS_URL),
      keyCaixasListaCached: redisHasLista,
      ttlSeconds: 600
    },
    localCache: {
      keysCount: myCache.keys().length,
      ttlSeconds: 600
    }
  });
});

// --- SEPARADORES ---
app.get('/api/separadores', (req: Request, res: Response) => {
  const isRefresh = req.query.refresh === 'true';
  const { limit: qLimit, all } = req.query;
  const cacheKey = `separadores_all_${all || 'false'}_limit_${qLimit || 'none'}`;

  if (!isRefresh) {
    const cached = myCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
  }

  const separadores = db.getSeparadores();
  const lancamentos = db.getLancamentos();

  // Group once instead of scanning all launches once per collaborator.
  const bySeparador = new Map<string, typeof lancamentos>();
  for (const row of lancamentos) {
    const group = bySeparador.get(row.separador_id);
    if (group) group.push(row); else bySeparador.set(row.separador_id, [row]);
  }
  let withStats = separadores.map(s => {
    const userLaunches = bySeparador.get(s.id) || [];
    const totalItens = userLaunches.reduce((acc, l) => acc + (l.pedidoPendente ? 0 : (Number(l.itens) || 1)), 0)+reportedMaterials(userLaunches).adjustment;
    const totalPedidos = new Set(userLaunches.map(l => (l.pedidoPendente ? 'PROVISORIO_CAIXA:'+l.caixa : l.pedido))).size;
    const ultimoLancamento = userLaunches.length > 0 ? userLaunches[0].data : null;

    return {
      ...s,
      total_caixas: userLaunches.length,
      total_itens: totalItens,
      total_pedidos: totalPedidos,
      ultimo_lancamento: ultimoLancamento
    };
  });

  if (all !== 'true' && qLimit) {
    const limitNum = Math.min(Math.max(1, parseInt(qLimit as string, 10) || 50), 50);
    withStats = withStats.slice(0, limitNum);
  }

  myCache.set(cacheKey, withStats, 1200);
  res.json(withStats);
});

const pendingSeparadorCreates = new Set<string>();

app.post('/api/separadores', async (req: Request, res: Response) => {
  const { nome, autor } = req.body;
  if (!nome || typeof nome !== 'string' || !nome.trim()) {
    return res.status(400).json({ error: 'Nome do colaborador é obrigatório' });
  }

  const cleanNome = nome.trim();
  const normalizedKey = cleanNome.toLowerCase();

  // Proteção contra múltiplos cliques rápidos e requisições simultâneas
  if (pendingSeparadorCreates.has(normalizedKey)) {
    await new Promise(r => setTimeout(r, 400));
    const created = db.getSeparadorByNome(cleanNome);
    if (created) {
      return res.status(200).json(created);
    }
  }

  pendingSeparadorCreates.add(normalizedKey);
  try {
    const existing = db.getSeparadorByNome(cleanNome);
    if (existing) {
      if (!existing.ativo) {
        existing.ativo = true;
        await db.updateSeparador(existing.id, { ativo: true });
        invalidateCache(`Colaborador ${cleanNome} reativado`);
        broadcastSSE('SEPARADOR_UPDATED', existing, autor || 'Supervisor');
        return res.status(200).json(existing);
      }
      return res.status(409).json({ 
        error: `O colaborador "${cleanNome}" já está cadastrado no sistema.`,
        collaborator: existing
      });
    }

    const newSep = await db.addSeparador(cleanNome);
    invalidateCache(`Novo colaborador ${cleanNome} cadastrado`);
    broadcastSSE('SEPARADOR_CREATED', newSep, autor || 'Supervisor');
    res.status(201).json(newSep);
  } finally {
    pendingSeparadorCreates.delete(normalizedKey);
  }
});

app.post('/api/separadores/import', async (req: Request, res: Response) => {
  const { rows, autor } = req.body;
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'Nenhuma linha válida fornecida para importação de colaboradores' });
  }

  const stats = await db.bulkUpsertSeparadores(rows);
  invalidateCache(`Lote de separadores importado: ${rows.length} registros`);
  broadcastSSE('SEPARADORES_IMPORTED', { stats, count: rows.length }, autor || 'Supervisor');
  res.json({ success: true, ...stats });
});

app.put('/api/separadores/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { nome, ativo, autor } = req.body;

  const updated = await db.updateSeparador(id, { nome, ativo });
  if (!updated) {
    return res.status(404).json({ error: 'Separador não encontrado' });
  }

  invalidateCache(`Separador ${id} atualizado`);
  broadcastSSE('SEPARADOR_UPDATED', updated, autor || 'Supervisor');
  res.json(updated);
});

app.delete('/api/separadores/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const success = await db.deleteSeparador(id);
  if (!success) {
    return res.status(404).json({ error: 'Separador não encontrado' });
  }
  invalidateCache(`Separador ${id} excluído`);
  broadcastSSE('SEPARADOR_DELETED', { id }, (req.query.autor as string) || 'Supervisor');
  res.json({ success: true, id });
});

// --- TEMPO OCIOSO & PAUSAS / ALMOÇO ---
app.get('/api/tempo_ocioso', (req: Request, res: Response) => {
  const isRefresh = req.query.refresh === 'true';
  const { data, separador_id, status, tipo, limit: qLimit, all } = req.query;
  const cacheKey = `tempo_ocioso_data_${data || 'all'}_sep_${separador_id || 'all'}_status_${status || 'all'}_tipo_${tipo || 'all'}_limit_${qLimit || '50'}_all_${all || 'false'}`;

  if (!isRefresh) {
    const cached = myCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
  }

  const list = db.getTemposOciosos();
  let filtered = list;
  if (data) {
    filtered = filtered.filter(t => t.data === data);
  }
  if (separador_id) {
    filtered = filtered.filter(t => t.separador_id === separador_id);
  }
  if (status) {
    filtered = filtered.filter(t => t.status === status);
  }
  if (tipo) {
    filtered = filtered.filter(t => t.tipo === tipo);
  }

  if (all !== 'true' && qLimit) {
    const limitNum = Math.min(Math.max(1, parseInt(qLimit as string, 10) || 50), 50);
    filtered = filtered.slice(0, limitNum);
  }

  myCache.set(cacheKey, filtered, 1200);
  res.json(filtered);
});

app.post('/api/tempo_ocioso/iniciar', async (req: Request, res: Response) => {
  const { separador_id, tipo, observacao, autor_nome, autor_email, hora_inicio, data } = req.body;
  if (!separador_id) {
    return res.status(400).json({ error: 'Colaborador é obrigatório' });
  }

  const record = await db.iniciarTempoOcioso({
    separador_id,
    tipo: tipo || 'Almoço',
    observacao,
    autor_nome,
    autor_email,
    hora_inicio,
    data
  });

  invalidateCache(`Pausa ${tipo} iniciada para colaborador ${separador_id}`);
  broadcastSSE('TEMPO_OCIOSO_STARTED', record, autor_nome || 'Supervisor');
  res.status(201).json(record);
});

app.post('/api/tempo_ocioso/finalizar', async (req: Request, res: Response) => {
  const { id, observacao, hora_fim, autor_nome } = req.body;
  if (!id) {
    return res.status(400).json({ error: 'ID do registro de tempo ocioso é obrigatório' });
  }

  const updated = await db.finalizarTempoOcioso(id, observacao, hora_fim);
  if (!updated) {
    return res.status(404).json({ error: 'Registro de tempo ocioso não encontrado' });
  }

  invalidateCache(`Pausa ${id} finalizada`);
  broadcastSSE('TEMPO_OCIOSO_FINISHED', updated, autor_nome || 'Supervisor');

  // Envio seguro em segundo plano para o SharePoint / Power Automate
  const tolerancias: Record<string, number> = {
    'Almoço': 60,
    'Café / Lanche': 15,
    'Banheiro / Higiene': 10,
    'Reunião / DDS / Treinamento': 30,
    'Ambulatório / Saúde': 20,
    'Troca de Pallet / Limpeza': 15,
    'Aguardando Abastecimento': 15,
    'Manutenção / Equipamento': 15,
    'Outros': 10
  };
  const tol = tolerancias[updated.tipo] || 10;
  const dur = updated.duracao_minutos || 0;
  const ocioso = dur > tol ? dur - tol : 0;

  sharePointService.enqueue({
    tipo_evento: 'PAUSA_FINALIZADA',
    data: updated.data,
    hora: updated.hora_fim || new Date().toLocaleTimeString('pt-BR'),
    colaborador: updated.separador_nome,
    tipo_pausa: updated.tipo,
    hora_inicio: updated.hora_inicio,
    hora_fim: updated.hora_fim,
    duracao_minutos: dur,
    ociosidade_excedente_minutos: ocioso,
    observacao: updated.observacao,
    supervisor: autor_nome || 'Supervisor',
    timestamp: new Date().toISOString()
  });

  res.json(updated);
});

app.post('/api/tempo_ocioso/manual', async (req: Request, res: Response) => {
  const { separador_id, tipo, data, hora_inicio, hora_fim, duracao_minutos, observacao, autor_nome, autor_email } = req.body;
  if (!separador_id || !tipo || !hora_inicio) {
    return res.status(400).json({ error: 'Campos obrigatórios ausentes (colaborador, tipo, hora_inicio)' });
  }

  const record = await db.addTempoOciosoManual({
    separador_id,
    tipo,
    data,
    hora_inicio,
    hora_fim,
    duracao_minutos,
    observacao,
    autor_nome,
    autor_email
  });

  invalidateCache(`Pausa manual registrada para ${separador_id}`);
  broadcastSSE('TEMPO_OCIOSO_CREATED', record, autor_nome || 'Supervisor');
  res.status(201).json(record);
});

app.put('/api/tempo_ocioso/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { autor_nome, ...updates } = req.body;

  const updated = await db.updateTempoOcioso(id, updates);
  if (!updated) {
    return res.status(404).json({ error: 'Registro de tempo ocioso não encontrado' });
  }

  invalidateCache(`Tempo ocioso ${id} atualizado`);
  broadcastSSE('TEMPO_OCIOSO_UPDATED', updated, autor_nome || 'Supervisor');
  res.json(updated);
});

app.delete('/api/tempo_ocioso/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const success = await db.deleteTempoOcioso(id);
  if (!success) {
    return res.status(404).json({ error: 'Registro de tempo ocioso não encontrado' });
  }

  invalidateCache(`Tempo ocioso ${id} excluído`);
  broadcastSSE('TEMPO_OCIOSO_DELETED', { id }, (req.query.autor as string) || 'Supervisor');
  res.json({ success: true, id });
});

// --- MEDIÇÃO DE TEMPO OCIOSO E INTERVALO ENTRE LOTES BIPADOS ---
app.get('/api/tempos-operacao/metricas', (req: Request, res: Response) => {
  const { data, user_email, adminKey } = req.query;
  const email = (user_email as string) || (req.headers['x-user-email'] as string);
  const key = (adminKey as string) || (req.headers['x-admin-key'] as string);

  const requester = email ? db.getSupervisorByEmail(email) : null;
  const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
  const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

  // Usuários de nível hierárquico superior (>= 2: Líder, Supervisor, Gestor, Admin, Felipe) ou chave master
  const canViewTeamMetrics = isMaster || reqLevel >= 2;

  // Do not run the report for a forbidden request. Cache only the shared
  // calculation, never the permission decision or the response.
  if (!canViewTeamMetrics && !req.query.operador_id) {
    return res.status(403).json({error:'Acesso restrito. Apenas líderes, supervisores e gestores autorizados podem consultar o detalhamento individual de produtividade dos colaboradores.', requiresElevation:true});
  }
  const requestedDay = typeof data === 'string' ? data : undefined;
  const cacheKey = 'stats_metricas_' + (requestedDay || 'today');
  let metricas = myCache.get<ReturnType<typeof db.getMetricasProdutividadeOperadores>>(cacheKey);
  if (!metricas) {
    metricas = db.getMetricasProdutividadeOperadores(requestedDay);
    // Keep only the latest report key, not an unbounded collection of dates.
    myCache.del(myCache.keys().filter(k => k.startsWith('stats_metricas_')));
    myCache.set(cacheKey, metricas, 10);
  }

  if (!canViewTeamMetrics) {
    const sepId = req.query.operador_id as string;
    if (sepId) {
      const own = metricas.filter(m => m.operadorId === sepId);
      return res.json(own);
    }
    return res.status(403).json({
      error: 'Acesso restrito. Apenas líderes, supervisores e gestores autorizados podem consultar o detalhamento individual de produtividade dos colaboradores.',
      requiresElevation: true
    });
  }

  res.json(metricas);
});

app.get('/api/tempos-operacao/historico', (req: Request, res: Response) => {
  const { operador_id, data, limite, user_email, adminKey } = req.query;
  const email = (user_email as string) || (req.headers['x-user-email'] as string);
  const key = (adminKey as string) || (req.headers['x-admin-key'] as string);

  const requester = email ? db.getSupervisorByEmail(email) : null;
  const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
  const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

  if (!isMaster && reqLevel < 2) {
    return res.status(403).json({
      error: 'Acesso restrito à liderança para auditoria de histórico de tempos entre lotes.',
      requiresElevation: true
    });
  }

  const historico = db.getTemposOperacao({
    operadorId: operador_id as string,
    data: data as string,
    limite: limite ? parseInt(limite as string, 10) : 100
  });

  res.json(historico);
});

// Relatório Consolidado de Histórico de Bipes por Período e Detalhamento de Intervalos
app.get(
  '/api/tempos-operacao/historico-bipes',
  async (req: Request, res: Response) => {
    try {
      await db.atualizarExclusoesIntervalos();

      const {
        periodo,
        dataInicio,
        dataFim,
        operador_id,
        limiarMinutos
      } = req.query;

      const hoje = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());

      const inicio = (dataInicio as string) || hoje;
      const fim = (dataFim as string) || inicio;

      const relatorio = db.getRelatorioHistoricoBipes({
        periodo: (periodo as any) || 'hoje',
        dataInicio: inicio,
        dataFim: fim,
        operadorId: (operador_id as string) || 'todos',
        limiarMinutos: limiarMinutos
          ? Number(limiarMinutos)
          : undefined
      });

      return res.json(relatorio);
    } catch (erro) {
      console.error('Erro ao carregar histórico de bipes:', erro);

      return res.status(503).json({
        error: 'Não foi possível carregar o histórico e suas exclusões. Tente novamente.'
      });
    }
  }
);

// Validação de permissões e auditoria para exportação de dados (CSV / Excel)
app.post('/api/tempos-operacao/validar-exportacao', (req: Request, res: Response) => {
  const { user_email } = req.body;
  const email = (user_email as string) || (req.headers['x-user-email'] as string);

  const requester = email ? db.getSupervisorByEmail(email) : null;
  const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

  if (reqLevel < 1) {
    return res.status(403).json({
      error: 'Permissão insuficiente para exportar dados do sistema.',
      allowed: false
    });
  }

  console.info(JSON.stringify({ event: 'operational_export', userId: req.authenticatedUser?.id }));

  return res.json({
    allowed: true,
    user: requester ? { name: requester.name, role: requester.role, cargo: requester.cargo } : null
  });
});
app.post(
  '/api/tempos-operacao/excluir-intervalos',
  async (req: Request, res: Response) => {
    try {
      const {
        email,
        password,
        operadorId,
        dataInicio,
        dataFim,
        intervaloId,
        escopo,
        confirmacao
      } = req.body;

      if (
        typeof email !== 'string' ||
        typeof password !== 'string'
      ) {
        return res.status(400).json({
          error: 'Informe as credenciais do administrador.'
        });
      }

      const administrador = db.getSupervisorByEmail(
        email.trim().toLowerCase()
      );

      if (
        !administrador ||
        administrador.role !== 'administrador' ||
        !verifyPassword(
          password,
          administrador.passwordHash,
          administrador.passwordSalt
        )
      ) {
        return res.status(403).json({
          error: 'Acesso negado. Confirme a senha de uma conta administradora.'
        });
      }

      if (
        typeof operadorId !== 'string' ||
        typeof dataInicio !== 'string' ||
        typeof dataFim !== 'string' ||
        (escopo !== 'um' && escopo !== 'periodo') ||
        confirmacao !== 'APAGAR' ||
        (
          escopo === 'um' &&
          (
            typeof intervaloId !== 'string' ||
            !intervaloId.trim()
          )
        )
      ) {
        return res.status(400).json({
          error: 'Selecione o colaborador, o período e confirme a exclusão.'
        });
      }

      const resultado = await db.excluirIntervalosProdutividade({
        operadorId,
        dataInicio,
        dataFim,
        intervaloId: escopo === 'um' ? intervaloId : undefined,
        administradorId: administrador.id
      });

      invalidateCache('Exclusão administrativa de intervalos');

      broadcastSSE(
        'FULL_SYNC',
        { action: 'intervalos_excluidos', operadorId },
        administrador.name
      );

      return res.json({
        success: true,
        quantidade: resultado.quantidade,
        message: resultado.quantidade > 0
          ? `${resultado.quantidade} intervalo(s) removido(s) do relatório. Os picklists foram preservados.`
          : 'Nenhum intervalo correspondente foi encontrado.'
      });
    } catch (erro) {
      console.error('Erro ao excluir intervalos:', erro);

      return res.status(500).json({
        error: 'Não foi possível concluir a exclusão. Atualize o histórico antes de tentar novamente.'
      });
    }
  }
);

// Prévia de exclusão de métricas antigas (restrito aos cargos de maior nível)
app.get('/api/tempos-operacao/previa-exclusao-antigas', (req: Request, res: Response) => {
  try {
    const email = (req.query.user_email as string) || (req.headers['x-user-email'] as string);
    const key = (req.query.adminKey as string) || (req.headers['x-admin-key'] as string);
    const dataCorte = req.query.dataCorte as string;

    if (!dataCorte) {
      return res.status(400).json({ error: 'Data de corte é obrigatória.' });
    }

    const requester = email ? db.getSupervisorByEmail(email.toLowerCase().trim()) : null;
    const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
    const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

    // Acesso restrito somente aos cargos de maior nível (Nível 3 / Administrador / Master)
    if (!isMaster && reqLevel < 3 && requester?.role !== 'administrador') {
      return res.status(403).json({
        error: 'Acesso negado. Apenas usuários dos cargos de maior nível hierárquico podem consultar a prévia de exclusão.',
        requiresElevation: true
      });
    }

    const previa = db.getPreviaExclusaoMetricasAntigas(dataCorte);
    return res.json(previa);
  } catch (err: any) {
    console.error('Erro ao calcular prévia de exclusão de métricas antigas:', err);
    return res.status(400).json({ error: err?.message || 'Erro ao calcular prévia de exclusão.' });
  }
});

// Exclusão definitiva de métricas antigas (restrito aos cargos de maior nível com confirmação e senha)
app.post('/api/tempos-operacao/excluir-metricas-antigas', async (req: Request, res: Response) => {
  try {
    const { dataCorte, password, confirmacao, email: bodyEmail, adminKey } = req.body;
    const email = (bodyEmail as string) || (req.headers['x-user-email'] as string);
    const key = (adminKey as string) || (req.headers['x-admin-key'] as string);

    if (!email && !key) {
      return res.status(401).json({ error: 'Identificação do usuário responsável é obrigatória.' });
    }

    const requester = email ? db.getSupervisorByEmail(email.toLowerCase().trim()) : null;
    const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
    const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

    // Validação estrita de nível hierárquico
    if (!isMaster && reqLevel < 3 && requester?.role !== 'administrador') {
      return res.status(403).json({
        error: 'Acesso negado. Apenas usuários dos cargos de maior nível hierárquico podem realizar a exclusão de métricas históricas.',
        requiresElevation: true
      });
    }

    if (!dataCorte || typeof dataCorte !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dataCorte)) {
      return res.status(400).json({ error: 'Data de corte inválida (formato esperado: AAAA-MM-DD).' });
    }

    if (confirmacao !== 'EXCLUIR') {
      return res.status(400).json({ error: 'Confirmação textual obrigatória. Digite EXCLUIR para confirmar.' });
    }

    // Validação de senha administrativa
    if (!isMaster) {
      if (!password || typeof password !== 'string' || !password.trim()) {
        return res.status(400).json({ error: 'Senha de confirmação do administrador é obrigatória.' });
      }
      if (!requester) {
        return res.status(404).json({ error: 'Conta de usuário não encontrada.' });
      }

      const isFelipe = requester.id === 'sup_admin_felipe' || requester.email.toLowerCase().trim() === MASTER_ADMIN_EMAIL;
      const inputPass = password.trim();
      let isValidPassword = false;

      if (isFelipe) {
        if (!requester.passwordHash && FELIPE_DEFAULT_PASSWORD && inputPass === FELIPE_DEFAULT_PASSWORD) {
          isValidPassword = true;
        } else if (requester.passwordHash && requester.passwordSalt) {
          isValidPassword = verifyPassword(inputPass, requester.passwordHash, requester.passwordSalt);
        }
      } else {
        if (!requester.passwordHash) {
          isValidPassword = true;
        } else {
          isValidPassword = verifyPassword(inputPass, requester.passwordHash, requester.passwordSalt);
        }
      }

      if (!isValidPassword) {
        return res.status(401).json({ error: 'Senha incorreta. Ação bloqueada por segurança.' });
      }
    }

    const resultado = await db.excluirMetricasAntigas({
      dataCorte,
      usuarioNome: requester?.name || 'Administrador Master',
      usuarioEmail: requester?.email || MASTER_ADMIN_EMAIL,
      usuarioCargo: requester?.cargo || 'Administrador Geral'
    });

    invalidateCache('Exclusão de métricas antigas');
    broadcastSSE('METRICAS_ANTIGAS_EXCLUIDAS', resultado.audit, requester?.name || 'Administrador');

    return res.json(resultado);
  } catch (err: any) {
    console.error('Erro ao excluir métricas antigas:', err);
    return res.status(500).json({ error: err?.message || 'Erro interno ao processar exclusão de métricas antigas.' });
  }
});

app.get('/api/tempos-operacao/exclusoes-metricas-antigas', (req: Request, res: Response) => {
  const email = (req.query.user_email as string) || (req.headers['x-user-email'] as string);
  const key = (req.query.adminKey as string) || (req.headers['x-admin-key'] as string);
  const requester = email ? db.getSupervisorByEmail(email.toLowerCase().trim()) : null;
  const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
  const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

  if (!isMaster && reqLevel < 3 && requester?.role !== 'administrador') {
    return res.status(403).json({ error: 'Acesso negado.' });
  }

  res.json(db.getExclusoesMetricasAntigas());
});


app.get('/api/tempos-operacao/config', (_req: Request, res: Response) => {
  res.json(db.getConfigTemposOperacao());
});

app.post('/api/tempos-operacao/config', async (req: Request, res: Response) => {
  const { limiarPausaProlongadaMinutos, adminKey, user_email } = req.body;
  const email = user_email || (req.headers['x-user-email'] as string);
  const key = adminKey || (req.headers['x-admin-key'] as string);

  const requester = email ? db.getSupervisorByEmail(email) : null;
  const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
  const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

  // Apenas usuários de nível hierárquico superior (Supervisor, Líder, Gestor, Admin) ou chave Master podem alterar o parâmetro
  if (!isMaster && reqLevel < 2) {
    return res.status(403).json({
      error: 'Permissão negada. Apenas usuários de nível hierárquico superior (Líderes, Supervisores e Gestores) podem alterar configurações e regras de cálculo de pausas prolongadas.'
    });
  }

  const updatedConfig = await db.updateConfigTemposOperacao({
    limiarPausaProlongadaMinutos: Number(limiarPausaProlongadaMinutos)
  }, requester?.name || 'Administrador');

  broadcastSSE('CONFIG_TEMPOS_OPERACAO_UPDATED', updatedConfig, requester?.name || 'Sistema');
  res.json(updatedConfig);
});

// Encerramento de atividade por separador
app.post('/api/tempos-operacao/encerrar-atividade', async (req: Request, res: Response) => {
  try {
    const { operadorId, observacao, adminKey, user_email } = req.body;
    const email = user_email || (req.headers['x-user-email'] as string);
    const key = adminKey || (req.headers['x-admin-key'] as string);

    if (!operadorId) {
      return res.status(400).json({ error: 'ID do separador é obrigatório para encerrar a atividade.' });
    }

    const requester = email ? db.getSupervisorByEmail(email) : null;
    const isMaster = Boolean(key && key.trim() === ADMIN_MASTER_KEY);
    const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

    // Apenas usuários de nível hierárquico superior (Líderes, Supervisores e Gestores) ou chave Master
    if (!isMaster && reqLevel < 2) {
      return res.status(403).json({
        error: 'Permissão negada. Apenas líderes, supervisores e gestores autorizados podem encerrar a atividade de colaboradores.',
        requiresElevation: true
      });
    }

    const resultado = await db.encerrarAtividadeOperador({
      operadorId,
      usuarioResponsavel: requester?.name || 'Supervisor',
      observacao
    });

    broadcastSSE('ATIVIDADE_OPERADOR_ENCERRADA', resultado.estado, requester?.name || 'Sistema');

    const metricas = db.getMetricasProdutividadeOperadores();
    return res.json({
      success: true,
      jaEncerrado: resultado.jaEncerrado,
      estado: resultado.estado,
      metricas
    });
  } catch (err: any) {
    console.error('Erro ao encerrar atividade do separador:', err);
    return res.status(500).json({ error: 'Erro interno ao encerrar atividade do separador.' });
  }
});

app.get('/api/tempos-operacao/estados-atividade', (_req: Request, res: Response) => {
  res.json(db.getTodosEstadosAtividade());
});

// Zerar métricas de produtividade (Exclusivo para role === 'administrador')
app.post('/api/tempos-operacao/zerar-metricas', async (req: Request, res: Response) => {
  try {
    const colaboradorId = req.body.colaboradorId || req.body.operadorId;
    const password = req.body.password || req.body.senhaAdministrador || req.body.senha;
    const periodo = req.body.periodo;
    const motivo = req.body.motivo;
    const email = (req.body.email as string) || (req.body.emailAdministrador as string) || (req.headers['x-user-email'] as string);

    if (!email) {
      return res.status(401).json({ error: 'E-mail do administrador não fornecido.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const requester = db.getSupervisorByEmail(cleanEmail);

    if (!requester) {
      return res.status(404).json({ error: 'Conta de usuário não encontrada.' });
    }

    // Regra estrita: "exclusiva para contas com role === 'administrador'"
    if (requester.role !== 'administrador') {
      return res.status(403).json({
        error: 'Permissão negada. A opção de zerar métricas de produtividade é exclusiva para contas com perfil de administrador.',
        requiresElevation: true
      });
    }

    if (!password || typeof password !== 'string' || !password.trim()) {
      return res.status(400).json({ error: 'Confirmação da senha do administrador é obrigatória.' });
    }

    // Validação da senha do administrador
    const isFelipe = requester.id === 'sup_admin_felipe' || cleanEmail === MASTER_ADMIN_EMAIL;
    const inputPass = password.trim();
    let isValidPassword = false;

    if (isFelipe) {
      if (!requester.passwordHash && FELIPE_DEFAULT_PASSWORD && inputPass === FELIPE_DEFAULT_PASSWORD) {
        isValidPassword = true;
      } else if (requester.passwordHash && requester.passwordSalt) {
        isValidPassword = verifyPassword(inputPass, requester.passwordHash, requester.passwordSalt);
      }
    } else {
      if (!requester.passwordHash) {
        isValidPassword = true;
      } else {
        isValidPassword = verifyPassword(inputPass, requester.passwordHash, requester.passwordSalt);
      }
    }

    if (!isValidPassword) {
      return res.status(401).json({ error: 'Senha de administrador incorreta. Ação bloqueada por segurança.' });
    }

    if (periodo !== 'hoje' && periodo !== 'esta_semana') {
      return res.status(400).json({ error: 'Período inválido. Escolha "hoje" ou "esta_semana".' });
    }

    const reinicio = await db.reiniciarMetricasProdutividade({
      colaboradorId: (colaboradorId && colaboradorId !== 'todos') ? colaboradorId : 'todos',
      periodo,
      adminEmail: requester.email,
      adminNome: requester.name,
      motivo
    });

    broadcastSSE('PRODUTIVIDADE_ZERADA', reinicio, requester.name);

    const metricas = db.getMetricasProdutividadeOperadores();

    return res.json({
      success: true,
      message: `Indicadores de produtividade zerados com sucesso para ${reinicio.tipoEscopo === 'todos' ? 'todos os colaboradores' : reinicio.colaboradoresAfetados[0]?.nome || 'o colaborador selecionado'}.`,
      reinicio,
      metricas
    });
  } catch (err: any) {
    console.error('Erro ao zerar métricas de produtividade:', err);
    return res.status(500).json({ error: err?.message || 'Erro interno ao processar zeragem de métricas.' });
  }
});

// Lista o histórico de reinícios dos indicadores para auditoria
app.get('/api/tempos-operacao/reinicios', (req: Request, res: Response) => {
  const email = (req.query.user_email as string) || (req.headers['x-user-email'] as string);
  const requester = email ? db.getSupervisorByEmail(email) : null;
  const isMaster = Boolean(req.headers['x-admin-key'] === ADMIN_MASTER_KEY);
  const reqLevel = requester ? getHierarchyLevel(requester.cargo, requester.role, requester.email) : 1;

  if (!isMaster && reqLevel < 2) {
    return res.status(403).json({
      error: 'Acesso restrito à liderança para auditoria de reinício de indicadores.',
      requiresElevation: true
    });
  }

  res.json(db.getReiniciosProdutividade());
});

// --- RANKING ---
app.get('/api/ranking', (req: Request, res: Response) => {
  const isRefresh = req.query.refresh === 'true';
  const { startDate, endDate, onlyActive, periodo } = req.query;
  const cacheKey = `ranking_start_${startDate || 'none'}_end_${endDate || 'none'}_active_${onlyActive || 'false'}_periodo_${periodo || 'Geral'}`;

  if (!isRefresh) {
    const cached = myCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
  }

  const lancamentos = db.getLancamentos();
  const separadores = db.getSeparadores();

  const summary = calculateRanking(lancamentos, separadores, {
    startDate: startDate as string,
    endDate: endDate as string,
    onlyActive: onlyActive === 'true',
    periodoName: (periodo as string) || 'Geral'
  });

  myCache.set(cacheKey, summary, 1200);
  res.json(summary);
});

// --- CACHE MANAGEMENT & STATUS ---
app.get('/api/cache/status', (_req: Request, res: Response) => {
  const stats = myCache.getStats();
  const keys = myCache.keys();
  res.json({
    status: 'ok',
    ttlSegundos: 1200,
    totalChaves: keys.length,
    chaves: keys,
    stats
  });
});

app.post('/api/cache/flush', (_req: Request, res: Response) => {
  invalidateCache('Solicitação manual de limpeza de cache');
  broadcastSSE('FULL_SYNC', { action: 'cache_flushed' }, 'Sistema');
  res.json({ success: true, message: 'Cache em memória limpo com sucesso' });
});

// Reset seed data endpoint (for testing/demo)
app.post('/api/admin/reset-seeds', (req: Request, res: Response) => {
  const fresh = db.resetToSeeds();
  broadcastSSE('FULL_SYNC', { action: 'seeds_reset' }, 'Admin');
  res.json({ success: true, message: 'Dados de demonstração restaurados com sucesso!' });
});

// --- NETWORK STORAGE & SERVIDOR DE REDE (F:\ / \\serverapd\publica) ---
app.get('/api/network-storage/info', (_req: Request, res: Response) => {
  res.json(db.getStorageInfo());
});

app.post('/api/network-storage/config', (req: Request, res: Response) => {
  const { networkPath } = req.body;
  if (!networkPath) {
    return res.status(400).json({ error: 'Caminho de rede obrigatório' });
  }
  const result = db.setNetworkPath(networkPath);
  res.json(result);
});

app.post('/api/network-storage/sync', (req: Request, res: Response) => {
  const { targetPath, autor } = req.body;
  const result = db.syncToNetwork(targetPath);
  broadcastSSE('NETWORK_SYNCED', result, autor || 'Supervisor');
  res.json(result);
});

app.get('/api/network-storage/download', (_req: Request, res: Response) => {
  if (!db.getFirebaseStatus().caixasBase.ready || !db.getFirebaseStatus().lancamentosCache.ready || !db.getFirebaseStatus().reiniciosCache.ready) {
    return res.status(503).json({ error: 'Aguarde a recuperação dos dados antes de exportar.' });
  }
  const { supervisores, ...operacional } = db.getFullDatabase();
  const fullData = { ...operacional, supervisores: supervisores.map(sanitizeSupervisor) };
  const filename = `database_expedicao_${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(fullData, null, 2));
});

app.get('/api/network-storage/download-excel', async (_req: Request, res: Response) => {
  try {
    const excelBuffer = await db.generateExcelDownload();
    const filename = `EXPEDICAO_PRODUTIVIDADE_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(excelBuffer);
  } catch (err: any) {
    res.status(500).json({ error: 'Erro ao gerar planilha Excel' });
  }
});

app.post('/api/network-storage/restore', async (req: Request, res: Response) => {
  try {
    const { database, autor } = req.body;
    if (!database) {
      return res.status(400).json({ error: 'Nenhum dado fornecido para restauração' });
    }
    if (typeof database !== 'object' || Array.isArray(database)) return res.status(400).json({ error: 'Backup inválido.' });
    const { supervisores: _ignoredAccounts, ...operacional } = database;
    const result = await db.restoreFullDatabase(operacional);
    invalidateCache('Backup restaurado');
    broadcastSSE('FULL_SYNC', { action: 'database_restored' }, autor || 'Supervisor');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Falha ao restaurar banco de dados' });
  }
});

app.get('/api/network-storage/generate-bat', (req: Request, res: Response) => {
  const drivePath = (req.query.path as string) || 'C:\\Users\\HUB\\OneDrive\\Base expedição\\database.json';
  
  if (typeof drivePath !== 'string' || drivePath.length > 260 || /[\x00-\x1f\x7f&|<>^%!"()]/.test(drivePath)) {
    return res.status(400).json({ error: 'Caminho inválido para o arquivo de configuração.' });
  }

  // Extrair o diretório pai do caminho
  const lastSlashIndex = Math.max(drivePath.lastIndexOf('\\'), drivePath.lastIndexOf('/'));
  const folderPath = lastSlashIndex > 0 ? drivePath.substring(0, lastSlashIndex) : drivePath;
  const isNetworkF = drivePath.toLowerCase().startsWith('f:\\') || drivePath.toLowerCase().startsWith('\\\\');

  const batScript = `@echo off
chcp 65001 > nul
cls
title CD Logistica - Sistema de Expedicao
echo ================================================================
echo    CD LOGISTICA - SISTEMA DE EXPEDICAO E PRODUTIVIDADE
echo    PASTA DEFINIDA: ${folderPath}
echo    ARQUIVO BANCO: ${drivePath}
echo ================================================================
echo.

${isNetworkF ? `echo [1/4] Verificando unidade de rede (\\\\serverapd\\publica)...
if exist "F:\\" (
    echo [OK] Unidade F: conectada e acessivel!
) else (
    echo [AVISO] Conectando unidade F: ao servidor \\\\serverapd\\publica...
    net use F: \\\\serverapd\\publica /persistent:yes 2>nul
)
` : `echo [1/4] Verificando diretorio de destino local / OneDrive...`}

echo.
echo [2/4] Criando e confirmando a pasta de expedicao...
if not exist "${folderPath}" (
    echo Criando pasta: "${folderPath}"...
    mkdir "${folderPath}" 2>nul
)
if exist "${folderPath}" (
    echo [OK] Pasta "${folderPath}" confirmada com sucesso!
) else (
    echo [AVISO] Nao foi possivel criar a pasta automaticamente. Verifique as permissoes.
)

echo.
echo [3/4] Inicializando arquivos de dados da expedicao...
echo Destino do Banco: ${drivePath}
echo.

echo ================================================================
echo    PASTA E ESTRUTURA CRIADAS COM SUCESSO!
echo    Diretorio: ${folderPath}
echo    Arquivo: ${drivePath}
echo ================================================================
echo.
pause
`;

  res.setHeader('Content-Type', 'application/x-bat');
  res.setHeader('Content-Disposition', 'attachment; filename="criar_pasta_expedicao.bat"');
  res.send(batScript);
});

// --- SHAREPOINT / POWER AUTOMATE CONFIG & TEST ---
app.get('/api/sharepoint/config', (req: Request, res: Response) => {
  res.json(sharePointService.getConfig());
});

app.post('/api/sharepoint/config', (req: Request, res: Response) => {
  try {
    res.json(sharePointService.updateConfig(req.body));
  } catch {
    res.status(400).json({ error: 'Informe um endereço HTTPS válido do Power Automate.' });
  }
});

app.post('/api/sharepoint/test', async (req: Request, res: Response) => {
  const { webhookUrl } = req.body;
  const result = await sharePointService.testConnection(webhookUrl);
  res.json(result);
});

app.post('/api/sharepoint/sync-history', async (req: Request, res: Response) => {
  try { res.json(await sharePointService.syncHistory(db.getLancamentos())); }
  catch { res.status(503).json({error:'Não foi possível preparar a fila permanente.'}); }
});

// --- FIREBASE FIRESTORE DIRECT ENDPOINTS ---
app.get('/api/firebase/status', (req: Request, res: Response) => {
  try {
    const status = db.getFirebaseStatus();
    const isCloud = !firestoreOnlyRequested() && isUpstashCloudActive();
    res.json({
      ...status,
      consumo:getDbUsage(),
      redis: {
        configured: !firestoreOnlyRequested(),
        connected: !firestoreOnlyRequested() && isRedisAvailable(),
        isCloud,
        provider: firestoreOnlyRequested() ? 'Desativado (Firestore-only)' : isCloud ? 'Upstash Redis Cloud (Cluster Ativo)' : 'Cache em Memória Local Persistente',
        latency: firestoreOnlyRequested() ? 'não aplicável' : isCloud ? '< 25ms' : '< 1ms',
        strategy: firestoreOnlyRequested() ? 'Redis desativado; Firestore é a persistência configurada.' : 'Camada de aceleração em memória: serve paginações e buscas repetidas sem consumir leituras do Firestore.'
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Erro ao verificar status do Firebase' });
  }
});

app.post('/api/firebase/sync', async (req: Request, res: Response) => {
  try {
    const success = await db.forceReloadFromFirestore();
    res.json({ success, status: db.getFirebaseStatus() });
  } catch (err: any) {
    res.status(500).json({ error: 'Erro ao sincronizar com Firebase' });
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
app.use('/api', (error: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(error);
  const status = Number(error?.status || error?.statusCode) || 500;
  res.status(status >= 400 && status <= 599 ? status : 500).json({ error: status < 500 ? error.message : 'A operação não foi confirmada. Tente novamente; se persistir, contate o administrador.' });
});

// --- VITE INTEGRATION & STATIC SERVING ---
async function startServer() {
  // Firestore-only bootstrap uses persisted operational snapshots; Redis is not required.
  assertFirestoreOnlyStartupSafe();
  const log = (event: { result: string; [key: string]: unknown }) => {
    const line = JSON.stringify({ event: 'startup', ...event });
    if (event.result === 'failed' || event.result === 'timeout') writeSync(2, line + '\n');
    else console.info(line);
  };
  // Monitoring is diagnostic only: its delayed metrics cannot certify the daily quota.
  if(!redisPrimary && process.env.FIRESTORE_BACKEND_TARGET==='cd-produtividade'){
    log({stage:'firestore_budget',result:'start',firestoreOnly:firestoreOnlyRequested(),applicationLimits:applicationBudgetEnabled(process.env)?applicationCaps:null});
    const isAuditIdentity=(()=>{
      try{return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON||'{}')?.client_email==='firestore-auditoria-ro@cd-produtividade.iam.gserviceaccount.com';}catch{return false;}
    })();
    try{
      const probe=await checkMonitoringAccess({project:'cd-produtividade',credentialsJson:process.env.GOOGLE_SERVICE_ACCOUNT_JSON});
      log({stage:'monitoring_access',result:'ok',isAuditIdentity,project:probe.project,quotaBaselineCertified:false});
      try{
        const usage=await observeFirestoreMetrics({project:'cd-produtividade',credentialsJson:process.env.GOOGLE_SERVICE_ACCOUNT_JSON});
        log({stage:'monitoring_usage',result:'ok',day:usage.day,observations:usage.observations,quotaBaselineCertified:false});
      }catch(error){
        const reason=error instanceof Error&&/^MONITORING_[A-Z_]+(?::HTTP_\d{3}:[A-Z0-9_]+:[A-Z0-9_]+)?$/.test(error.message)?error.message:'MONITORING_USAGE_ERROR';
        log({stage:'monitoring_usage',result:'failed',reason});
      }
    }catch(error){
      const reason=error instanceof Error&&/^MONITORING_[A-Z_]+(?::HTTP_\d{3}:[A-Z0-9_]+:[A-Z0-9_]+)?$/.test(error.message)?error.message:'MONITORING_PROBE_ERROR';
      log({stage:'monitoring_access',result:'failed',reason});
    }
  }
  if(!redisPrimary)await runStartupStage('firebase_identity', 30000, () => initializeFirestoreIdentity(log), log);
  if(!redisPrimary&&!firebasePrimaryTarget())await runStartupStage('redis_primary_guard',30000,()=>assertPrimaryModeCompatible(getRedisClient(),process.env,()=>verifyMigrationHandoff(getRedisClient())),log);
  if(firebasePrimaryTarget()&&!firestoreOnlyRequested())await runStartupStage('firebase_handoff',30000,()=>restorePublishedMigrationHandoff(),log);
  if(firestorePrimary)await runStartupStage('firebase_writer',30000,async()=>{const {getFirestoreDb}=await import('./server/firebase');await claimFirestoreWriter(getFirestoreDb());},log);
  console.info(redisPrimary?'Modo Redis principal; Firebase suspenso.':isFirestoreQuotaContingency() ? 'Identidade técnica Firebase autenticada; leitura indisponível por cota.' : 'Identidade técnica Firebase validada; acesso de leitura confirmado.');
  if(redisRequiredForStartup())await runStartupStage('redis_ping', 20000, async () => {
    const client = getRedisClient();
    if (!client || await client.ping() !== 'PONG') throw new Error('redis_unavailable');
  }, log);
  if(process.env.LANCAMENTOS_CONTINGENCIA_LOTE)console.warn('[Contingência] Lote de ambiente ignorado; use a importação administrativa autenticada.');
  // In Redis-primary mode, recover before binding TCP so Render cannot
  // advertise a listening but unavailable application.
  let firstAttempt=true;
  const recover=()=>recoveryGate.attempt(async()=>{
    if(!redisPrimary&&!firstAttempt&&isFirestoreQuotaContingency()&&Date.now()>=Date.parse('2026-12-12T09:00:00Z'))await probeFirestoreQuotaRecovery();
    firstAttempt=false;
    let complete=false;
    // Do not race a deadline against a non-cancellable DB initialization:
    // the single-flight gate remains closed until the actual attempt settles.
    const watchdog=setTimeout(()=>console.warn('[Recuperação] Consulta demorada; operação permanece bloqueada.'),120000);
    watchdog.unref();
    try{
      complete=await resourceBudget.run('startup-recovery','critical',()=>db.initialize(redisPrimary||isFirestoreQuotaContingency()))&&recoveredDependencies();
      if(!complete){console.warn('[Recuperação] Histórico ainda indisponível; serviço em manutenção segura.');return false;}
      const daily=summarizeLaunches(db.getLancamentos());
      console.info('[Produção] recuperação:',JSON.stringify({data:daily.data,total:daily.total,pedidos:daily.totalPedidosHoje,itens:daily.totalItensHoje,rssMiB:Math.round(process.memoryUsage.rss()/1048576)}));
      return true;
     }catch(error){
      const code=error instanceof Error?error.message.split(':')[0]:'';
      const known=['FIRESTORE_BOOTSTRAP_REQUIRED','FIRESTORE_BOOTSTRAP_INCONSISTENT','FIRESTORE_OPERATIONAL_REQUIRED_MISSING','FIRESTORE_OPERATIONAL_CORRUPT','FIRESTORE_BOX_MANIFEST_LEGACY_PRESENT','FIRESTORE_MANIFEST_CORRUPT','FIRESTORE_MANIFEST_PAGE_CORRUPT','FIRESTORE_OPERATIONAL_BOOTSTRAP_CHANGED','FIRESTORE_SUPERVISOR_ROSTER_CHANGED','FIRESTORE_PAGED_BOXES_PRODUCTION_TARGET_INVALID'];
      log({stage:'operational_recovery',result:'failed',reason:known.includes(code)?code:safeFirebaseReason(error)});
      return false;
    }
    finally{clearTimeout(watchdog);}
  });
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use('/assets', express.static(path.join(distPath, 'assets'), { index: false }));
    app.get('/logo-petra.svg', (_req, res) => res.sendFile(path.join(distPath, 'logo-petra.svg')));
    app.get('*', (req: Request, res: Response) => {
      if (path.posix.extname(req.path)) return res.sendStatus(404);
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  if(redisPrimary||firebasePrimaryTarget()){
    await requireOperationalStartup(recover);
    console.info(firebasePrimaryTarget()?'[Startup] Firestore operacional validado antes da abertura HTTP.':'[Startup] Redis operacional validado antes da abertura HTTP.');
  }
  app.listen(PORT, HOST, () => {
    console.info('[Migração] Estado das variáveis:',JSON.stringify({
      maintenance:migrationPause.maintenance,
      paused:migrationPause.paused,
      maintenancePresent:migrationPause.maintenancePresent,
      pausedPresent:migrationPause.pausedPresent,
      maintenanceValid:migrationPause.maintenanceValid,
      pausedValid:migrationPause.pausedValid,
      migrationPause:migrationPause.effective
    }));
    let workersStarted=false;
    const recoverAndStart=async()=>{
      if(!await recover()||workersStarted)return;
      workersStarted=true;
      if(!firestoreOnlyRequested()&&!migrationMaintenance&&!db.hasIncompleteHistory())setTimeout(()=>sharePointService.startQueue(()=>db.getLancamentos()),30000).unref();
      console.info('[Recuperação] Interface original liberada:',JSON.stringify({redisPrimary,missingMonths:db.getMissingLaunchMonths()}));
    };
    void recoverAndStart();
    setInterval(()=>{if(!recoveryGate.ready())void recoverAndStart();},15*60_000).unref();
    if(firebasePrimaryTarget()&&!migrationMaintenance&&!firestoreOnlyRequested()){
      let recoveringTasks=false;
      setInterval(()=>{
        if(recoveringTasks||!operationalDataReady())return;
        recoveringTasks=true;
        void recoverFirestoreTasks(100).catch(error=>{
          console.warn('[Workers] Recuperação de leases pendentes não confirmada.',{code:(error as any)?.code||'worker_recovery_unavailable'});
        }).finally(()=>{recoveringTasks=false;});
      },60_000).unref();
    }
    // Small serial batches, outside the HTTP import path. No timers for real beeps.
    let reconcilingPicking=false;
    const pickingBackoff=new RetryBackoff(redisPrimary?240_000:60_000,900_000);
    const reconcilePicking=async()=>{
      if(migrationMaintenance||reconcilingPicking||!pickingBackoff.ready()||!operationalDataReady()||db.hasIncompleteHistory())return;
      reconcilingPicking=true;
      try{
        const updated=await resourceBudget.run('picking-auto','optional',()=>db.reconciliarPickingAutomatico());
        pickingBackoff.success();
        if(updated.length){invalidateCache('Materiais conciliados automaticamente','launches');
          for(const lancamento of updated)broadcastSSE('LANCAMENTO_UPDATED',{lancamento},'Sistema');}
      }catch(error:any){const retryMs=pickingBackoff.failure();console.warn('[Picking] Base ou diário indisponível; próxima conferência automática preservada.',{code:error?.code||'unavailable',retryMs});}
      finally{reconcilingPicking=false;}
    };
    setTimeout(()=>void reconcilePicking(),90_000).unref();
    setInterval(()=>void reconcilePicking(),redisPrimary?120_000:30_000).unref();
    if(firebasePrimaryTarget()&&!migrationMaintenance&&!firestoreOnlyRequested()){
      const compactBackoff=new RetryBackoff(300000,3600000);let compactRunning=false;
      setInterval(()=>{if(compactRunning||!compactBackoff.ready()||!operationalDataReady())return;compactRunning=true;
        void resourceBudget.run('firestore-checkpoint','optional',async()=>{const {compactMigratedLaunches,compactMigratedBoxes}=await import('./server/firebase');await compactMigratedLaunches();await compactMigratedBoxes();})
        .then(()=>compactBackoff.success()).catch(()=>{compactBackoff.failure();console.warn('[Checkpoint] Compactação adiada; diário durável preservado.');}).finally(()=>{compactRunning=false;});
      },300000).unref();
    }
    setInterval(()=>resourceBudget.memorySnapshot(true),15_000).unref();
    setInterval(()=>void resourceBudget.refreshProvider(),300_000).unref();
    setInterval(()=>console.info('[Consumo] rotinas:',JSON.stringify(getDbUsage())),15*60_000).unref();
    if(!migrationMaintenance&&!firebasePrimaryTarget()&&!redisPrimary&&process.env.FIRESTORE_INCREMENTAL_SYNC_AUTHORIZED==='true'&&process.env.LANCAMENTOS_ESPELHAR_FIREBASE==='true'){
      let running=false;
      const mirror=async()=>{
        if(running||!operationalDataReady())return;
        running=true;
        try{await db.espelharDiarioNoFirebase();}
        catch(error){console.error('[Contingência] Firebase espelhamento não confirmado:',error instanceof Error?error.message:'erro desconhecido');}
        finally{running=false;}
      };
      setTimeout(()=>void mirror(),60_000).unref();
      setInterval(()=>void mirror(),120_000).unref();
    }
    log({ stage: 'http_listen', result: 'ok', host: HOST, port: PORT, rssMiB: Math.round(process.memoryUsage.rss() / 1048576) });
  }).once('error', (error: NodeJS.ErrnoException) => {
    const reason = ['EADDRINUSE', 'EACCES', 'EADDRNOTAVAIL'].includes(error.code || '') ? error.code : 'bind_error';
    log({ stage: 'http_listen', result: 'failed', reason });
    process.exit(1);
  });
}

void startServer().catch(() => {
  console.error('Inicialização interrompida antes de liberar a operação. Confira a última etapa de startup.');
  process.exit(1);
});

