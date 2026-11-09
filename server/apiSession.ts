import { randomBytes, createHash } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getHierarchyLevel } from './authSecurity';

const COOKIE = 'cd_session';
const MAX_AGE = 8 * 60 * 60 * 1000;
const IDLE = 20 * 60 * 1000;
type Session = { email: string; credential: string; created: number; touched: number; elevatedUntil?: number };
const sessions = new Map<string, Session>();
const attempts = new Map<string, { count: number; until: number }>();
const credential = (s: any) => createHash('sha256').update(`${s.passwordHash || ''}:${s.passwordSalt || ''}`).digest('hex');
function cookie(req: Request) {
  return (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '';
}
export function isSessionActive(token: string, findSupervisor: (email: string) => any): boolean {
  const session = sessions.get(token), now = Date.now();
  const actor = session ? findSupervisor(session.email) : null;
  return Boolean(session && actor && now - session.created < MAX_AGE && now - session.touched < IDLE && credential(actor) === session.credential);
}
export function revokeSession(req: Request, res: Response) {
  sessions.delete(cookie(req));
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', path: '/' });
}
export function issueSession(req: Request, res: Response, supervisor: any) {
  revokeSession(req, res);
  const now = Date.now();
  for (const [key, value] of sessions) if (now - value.created >= MAX_AGE || now - value.touched >= IDLE) sessions.delete(key);
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { email: supervisor.email.toLowerCase(), credential: credential(supervisor), created: now, touched: now });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', path: '/', maxAge: MAX_AGE });
}
export function elevateSession(req: Request) {
  const session = sessions.get(cookie(req));
  if (session) session.elevatedUntil = Date.now() + 5 * 60 * 1000;
}
export function requiredLevel(method: string, path: string): number {
  if (/^\/(network-storage|sharepoint|admin|firebase\/sync|cache\/flush)/.test(path)) return 3;
  if (/^\/tempos-operacao\/(zerar-metricas|excluir-|previa-exclusao|exclusoes-|reinicios|config|encerrar-atividade)/.test(path) && method !== 'GET') return 3;
  if (method === 'GET') return 1;
  if (['/auth/logout','/auth/change-password','/auth/verify-admin-key','/tempos-operacao/validar-exportacao','/caixas_base_check','/tempo_ocioso/iniciar','/tempo_ocioso/finalizar','/lancamentos','/lancamentos/batch','/bipar'].includes(path) && method === 'POST') return 1;
  if (path.startsWith('/auth/supervisores/') && method === 'PUT') return 1; // handler verifies self/target hierarchy
  if (path === '/auth/reset-password' || path === '/auth/reset-to-only-felipe') return 3;
  return 2;
}
export function apiSessionMiddleware(findSupervisor: (email: string) => any, validRecoveryKey: (key: unknown) => boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    const path = req.path;
    if (req.method !== 'GET' && req.headers.origin) {
      try { if (new URL(req.headers.origin).host !== req.headers.host) return res.status(403).json({ error: 'Origem da requisição não autorizada.' }); }
      catch { return res.status(403).json({ error: 'Origem inválida.' }); }
    }
    const credentialRoute = ['/auth/login','/auth/unlock-session','/auth/verify-admin-key','/auth/reset-password'].includes(path);
    if (credentialRoute) {
      const now = Date.now();
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      const key = `${req.ip}:${path}`;
      const entry = attempts.get(key) || { count: 0, until: now + 10 * 60 * 1000 };
      entry.count++; attempts.set(key, entry);
      if (entry.count > 20) return res.status(429).json({ error: 'Muitas tentativas. Aguarde dez minutos.' });
    }
    if ((req.method === 'GET' && path === '/health') || (req.method === 'POST' && ['/auth/login','/auth/unlock-session','/auth/logout'].includes(path))) return next();
    if (req.method === 'POST' && path === '/auth/reset-password' && validRecoveryKey(req.body?.adminKey)) { res.locals.authLevel = 3; return next(); }
    const token = cookie(req), session = sessions.get(token), now = Date.now();
    const supervisor = session ? findSupervisor(session.email) : null;
    if (!session || !supervisor || now - session.created >= MAX_AGE || now - session.touched >= IDLE || credential(supervisor) !== session.credential) {
      sessions.delete(token);
      return res.status(401).json({ error: 'Entre novamente para continuar.', sessionExpired: true });
    }
    const level = (session.elevatedUntil || 0) > now ? 3 : getHierarchyLevel(supervisor.cargo, supervisor.role, supervisor.email);
    if (level < requiredLevel(req.method, path)) return res.status(403).json({ error: 'Seu cargo não permite esta operação.' });
    session.touched = now;
    res.locals.actor = supervisor;
    res.locals.sessionToken = token;
    res.locals.authLevel = level;
    // Identity comes from the server session, never a caller-supplied email/name.
    req.headers['x-user-email'] = supervisor.email;
    req.query.requesterEmail = supervisor.email;
    req.query.user_email = supervisor.email;
    if (path === '/events') { req.query.email = supervisor.email; req.query.name = supervisor.name; }
    if (req.body && typeof req.body === 'object') {
      req.body.requesterEmail = supervisor.email;
      req.body.user_email = supervisor.email;
      req.body.autor_email = supervisor.email;
      req.body.autor = supervisor.name;
      req.body.autor_nome = supervisor.name;
      if (path.startsWith('/tempos-operacao/')) { req.body.email = supervisor.email; req.body.emailAdministrador = supervisor.email; }
    }
    next();
  };
}
