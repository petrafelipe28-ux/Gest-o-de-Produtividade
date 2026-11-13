import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
export interface SessionUser { id: string; email: string; name: string; passwordHash?: string; passwordSalt?: string; cargo?: string; role?: string; }
export interface SessionRecord { userId: string; credentialVersion: string; issuedAt: number; lastActivity: number; }
export interface SessionStore { get(key: string): Promise<string | null>; set(key: string, value: string, ttl: number, onlyExisting?: boolean): Promise<boolean>; del(key: string): Promise<void>; }
export const SESSION_IDLE_MS = 20 * 60_000;
const MAX_AGE_MS = 12 * 60 * 60_000;
const cookieName = 'cd_session';
export const credentialVersion = (user: SessionUser) => createHash('sha256').update(`${user.passwordHash || ''}:${user.passwordSalt || ''}`).digest('hex');
export class ServerSessions {
  constructor(private store: SessionStore, private secret: string, private now = () => Date.now()) { if (secret.length < 32) throw new Error('SESSION_SECRET deve ter pelo menos 32 caracteres.'); }
  private sign(id: string) { return createHmac('sha256', this.secret).update(id).digest('base64url'); }
  private key(token: string): string | null {
    const parts = token.split('.'); if (parts.length !== 2 || !/^[A-Za-z0-9_-]{43}$/.test(parts[0])) return null;
    const expected = Buffer.from(this.sign(parts[0])); const actual = Buffer.from(parts[1]);
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? `cd:sessions:v1:${parts[0]}` : null;
  }
  async issue(user: SessionUser): Promise<string> {
    const id = randomBytes(32).toString('base64url'); const now = this.now();
    if (!await this.store.set(`cd:sessions:v1:${id}`, JSON.stringify({userId:user.id,credentialVersion:credentialVersion(user),issuedAt:now,lastActivity:now}), SESSION_IDLE_MS/1000)) throw new Error('Não foi possível iniciar a sessão.');
    return `${id}.${this.sign(id)}`;
  }
  async validate(token: string, findUser: (id: string) => SessionUser | undefined, activity = false): Promise<SessionUser | null> {
    const key = this.key(token); if (!key) return null;
    const raw = await this.store.get(key); if (!raw) return null;
    let session: SessionRecord; try { session = JSON.parse(raw); } catch { return null; }
    const now = this.now(); const user = findUser(session.userId);
    if (!user || !Number.isFinite(session.issuedAt) || !Number.isFinite(session.lastActivity) || now-session.lastActivity >= SESSION_IDLE_MS || now-session.issuedAt >= MAX_AGE_MS || session.issuedAt > now || session.lastActivity < session.issuedAt || session.lastActivity > now || session.credentialVersion !== credentialVersion(user)) { await this.store.del(key); return null; }
    if (activity) {
      session.lastActivity = now;
      const ttl = Math.max(1, Math.min(SESSION_IDLE_MS, MAX_AGE_MS-(now-session.issuedAt))/1000);
      if (!await this.store.set(key,JSON.stringify(session),Math.floor(ttl),true)) return null;
    }
    return user;
  }
  async revoke(token: string) { const key = this.key(token); if (key) await this.store.del(key); }
}
export function readSessionCookie(header = ''): string { return header.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1) || ''; }
export function sessionCookie(token: string, secure: boolean): string { return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_MS/1000}${secure ? '; Secure' : ''}`; }
export function clearSessionCookie(secure: boolean): string { return `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`; }
