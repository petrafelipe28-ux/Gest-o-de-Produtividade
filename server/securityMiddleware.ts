import type { Request, Response, NextFunction } from 'express';
import { ServerSessions, readSessionCookie, sessionCookie, clearSessionCookie, type SessionUser } from './sessionSecurity';
import { getHierarchyLevel } from './authSecurity';

declare global { namespace Express { interface Request { authenticatedUser?: SessionUser; } } }
export function routeLevel(method: string, path: string): number {
  if (/^\/(network-storage|firebase|sharepoint|admin|stats\/firestore)(\/|$)/.test(path) || path === '/cache/flush' || path === '/cache/status' || path === '/auth/verify-admin-key' || /reset-to-only-felipe|reset-password/.test(path)) return 3;
  if (method === 'DELETE' && path === '/caixas_base') return 3;
  if (method==='GET' || method==='HEAD') return 1;
  if (method==='POST' && ['/auth/logout','/auth/activity','/auth/change-password','/tempos-operacao/validar-exportacao','/lancamentos','/lancamentos/lote','/lancamentos/batch','/bipar','/produtos/lote','/caixas_base_check'].includes(path)) return 1;
  if (method==='PUT' && /^\/auth\/supervisores\/[^/]+$/.test(path)) return 1; // Existing self/hierarchy checks remain.
  if (/^\/auth\/supervisores\//.test(path)) return 3;
  if (/zerar|reiniciar|excluir-metricas|excluir-intervalos|reset/.test(path)) return 3;
  if (/^\/(lancamentos|separadores|caixas_base|tempo_ocioso|tempos-operacao)(\/|$)/.test(path)) return 2;
  return 3;
}
export function createSecurity(options: { redis:()=>any; findUser:(id:string)=>SessionUser|undefined; secret:string; origin:string; production:boolean }) {
  const store = {
    get: async(key:string) => {const r=options.redis();if(!r)throw Error('Session storage unavailable');return r.get(key);},
    set: async(key:string,value:string,ttl:number,existing=false) => {const r=options.redis();if(!r)throw Error('Session storage unavailable');return (existing?await r.set(key,value,'EX',ttl,'XX'):await r.set(key,value,'EX',ttl))==='OK';},
    del: async(key:string) => {const r=options.redis();if(!r)throw Error('Session storage unavailable');await r.del(key);}
  };
  const sessions=new ServerSessions(store,options.secret);
  const issue=async(req:Request,res:Response,user:SessionUser)=>{
    const token=await sessions.issue(user);
    // Revoke previous session after replacement is safely stored.
    await sessions.revoke(readSessionCookie(req.headers.cookie));
    res.setHeader('Set-Cookie',sessionCookie(token,options.production));
  };
  const middleware=async(req:Request,res:Response,next:NextFunction)=>{
    try {
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Cache-Control','no-store');
      const p=req.path.toLowerCase().replace(/\/+$/, '') || '/';
      if (req.method==='GET' && ['/ready','/health'].includes(p)) return next();
      const mutable=!['GET','HEAD','OPTIONS'].includes(req.method);
      if (mutable && req.headers.origin!==options.origin) return res.status(403).json({error:'Origem da requisição não autorizada.'});
      if (['/auth/login','/auth/unlock-session','/auth/register'].includes(p) && req.method==='POST') {
        const r=options.redis();if(!r)throw Error('Session storage unavailable');
        // Trusted socket address only; no client-controlled forwarding header.
        const key='cd:auth-rate:'+req.socket.remoteAddress;
        const count=await r.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end return n",1,key);
        if(Number(count)>60){res.setHeader('Retry-After','60');return res.status(429).json({error:'Muitas tentativas. Aguarde um minuto.'});}
        if(p!=='/auth/register')return next();
        // Account creation is an authenticated manager operation.
      }
      // Logout can clear an already-expired cookie; origin checks still apply.
      if(p==='/auth/logout' && req.method==='POST') return next();
      const user=await sessions.validate(readSessionCookie(req.headers.cookie),options.findUser,mutable);
      if(!user)return res.status(401).json({error:'Confirme sua senha atual para continuar.',sessionExpired:true});
      req.authenticatedUser=user;
      const level=getHierarchyLevel(user.cargo,user.role,user.email);
      if(level<(p==='/auth/register'?3:routeLevel(req.method,p)))return res.status(403).json({error:'Seu perfil não possui permissão para esta operação.'});
      req.headers['x-user-email']=user.email;
      if (level < 3) {
        delete req.headers['x-admin-key'];
        delete req.query.adminKey;
      }
      // Replace actor claims, but preserve target account email/name and operational data.
      req.query.requesterEmail=user.email;
      req.query.user_email=user.email;
      req.query.autor=user.name;
      if(p==='/events'){req.query.name=user.name;req.query.email=user.email;}
      if(mutable)res.once('finish',()=>console.info(JSON.stringify({event:'security_action',userId:user.id,method:req.method,route:req.route?.path || p,status:res.statusCode,at:new Date().toISOString()})));
      next();
    } catch {res.status(503).json({error:'Não foi possível validar a sessão. Tente novamente.'});}
  };
  const bindActor = (req: Request, res: Response, next: NextFunction) => {
    const user = req.authenticatedUser;
    if (!user || !req.body || typeof req.body !== 'object') return next();
    const path = req.path.toLowerCase().replace(/\/+$/, '');
    if (req.method === 'POST' && ['/lancamentos', '/lancamentos/batch'].includes(path) &&
        req.body.expectedActorId !== undefined && req.body.expectedActorId !== user.id) {
      return res.status(401).json({error:'A conta ativa mudou. Confirme sua senha para continuar com esta fila.',sessionExpired:true});
    }
    if (getHierarchyLevel(user.cargo, user.role, user.email) < 3) req.body.adminKey = undefined;
    Object.assign(req.body, {
      requesterEmail: user.email, user_email: user.email,
      autor: user.name, autor_nome: user.name, autor_email: user.email,
    });
    if (/zerar|reiniciar|excluir-metricas|excluir-intervalos/.test(path)) {
      req.body.email = user.email;
      req.body.emailAdministrador = user.email;
    }
    next();
  };
  const logout=async(req:Request,res:Response)=>{await sessions.revoke(readSessionCookie(req.headers.cookie));res.setHeader('Set-Cookie',clearSessionCookie(options.production));res.json({success:true});};
  return {middleware,bindActor,issue,logout,sessions};
}
