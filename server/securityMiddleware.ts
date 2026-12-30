import type { Request, Response, NextFunction } from 'express';
import { ServerSessions, readSessionCookie, sessionCookie, clearSessionCookie, type SessionUser } from './sessionSecurity';
import { getHierarchyLevel } from './authSecurity';
import type { SessionStore } from './sessionSecurity';
import type { LoginRateLimitStore } from './firestoreSessionStore';

declare global { namespace Express { interface Request { authenticatedUser?: SessionUser; } } }
export function routeLevel(method: string, path: string): number {
  if (/^\/(network-storage|firebase|sharepoint|admin|stats\/firestore)(\/|$)/.test(path) || path === '/cache/flush' || path === '/cache/status' || path === '/auth/verify-admin-key' || /reset-to-only-felipe|reset-password/.test(path)) return 3;
  if (method === 'DELETE' && path === '/caixas_base') return 3;
  if (method==='GET' || method==='HEAD') return 1;
  if (method==='POST' && ['/recovery/scan','/auth/logout','/auth/activity','/auth/change-password','/tempos-operacao/validar-exportacao','/lancamentos','/lancamentos/lote','/lancamentos/batch','/bipar','/produtos/lote','/caixas_base_check'].includes(path)) return 1;
  if (method==='PUT' && /^\/auth\/supervisores\/[^/]+$/.test(path)) return 1; // Existing self/hierarchy checks remain.
  if (/^\/auth\/supervisores\//.test(path)) return 3;
  if (/zerar|reiniciar|excluir-metricas|excluir-intervalos|reset/.test(path)) return 3;
  if (/^\/(lancamentos|separadores|caixas_base|tempo_ocioso|tempos-operacao)(\/|$)/.test(path)) return 2;
  return 3;
}
export function createSecurity(options: { redis:()=>any; findUser:(id:string)=>SessionUser|undefined; secret:string; origin:string; production:boolean; firestorePrimary?:boolean; sessionStore?:SessionStore; loginRateLimitStore?:LoginRateLimitStore }) {
  if(options.firestorePrimary&&(!options.sessionStore||!options.loginRateLimitStore||
    typeof options.sessionStore.get!=='function'||typeof options.sessionStore.set!=='function'||typeof options.sessionStore.del!=='function'||
    typeof options.loginRateLimitStore.consume!=='function'))throw Error('FIRESTORE_SECURITY_STORES_REQUIRED');
  const store:SessionStore = options.sessionStore || {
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
        // Trusted socket address only; no client-controlled forwarding header.
        const key='cd:auth-rate:'+req.socket.remoteAddress;
        let count:number;
        if(options.firestorePrimary&&options.loginRateLimitStore){
         count=await options.loginRateLimitStore.consume(key,60,60);
        }else{
         const r=options.redis();if(!r)throw Error('Session storage unavailable');
         count=Number(await r.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end return n",1,key));
        }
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
      if(req.body && typeof req.body==='object') {
        if(level<3) req.body.adminKey=undefined;
        req.body.requesterEmail=user.email;req.body.user_email=user.email;
        req.body.autor=user.name;req.body.autor_nome=user.name;req.body.autor_email=user.email;
        if(/zerar|reiniciar|excluir-metricas|excluir-intervalos/.test(p)){req.body.email=user.email;req.body.emailAdministrador=user.email;}
      }
      if(mutable)res.once('finish',()=>console.info(JSON.stringify({event:'security_action',userId:user.id,method:req.method,route:req.route?.path || p,status:res.statusCode,at:new Date().toISOString()})));
      next();
    } catch(error:any) {
      const code=String(error?.code||'');
      const reason=['REDIS_BUDGET','REDIS_CIRCUIT_OPEN','REDIS_UNAVAILABLE','REDIS_USAGE_UNKNOWN'].includes(code)?code:'SESSION_STORE_UNAVAILABLE';
      console.warn(JSON.stringify({event:'session_validation_unavailable',reason,method:req.method,path:req.path.split('/').slice(0,4).join('/')}));
      res.setHeader('Retry-After',reason==='REDIS_BUDGET'?'60':'3');
      const unavailable=options.firestorePrimary
        ? 'Não foi possível validar a sessão no Firestore; nenhuma operação deste lote foi iniciada.'
        : reason==='REDIS_BUDGET'
          ? 'Orçamento preventivo do Redis indisponível; nenhuma operação deste lote foi iniciada.'
          : 'Não foi possível validar a sessão no Redis; nenhuma operação deste lote foi iniciada.';
      res.status(503).json({error:unavailable,code:reason,sessionValidationUnavailable:true});
    }
  };
  const logout=async(req:Request,res:Response)=>{await sessions.revoke(readSessionCookie(req.headers.cookie));res.setHeader('Set-Cookie',clearSessionCookie(options.production));res.json({success:true});};
  return {middleware,issue,logout,sessions};
}
