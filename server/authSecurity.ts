import crypto from 'node:crypto';
import { Supervisor } from '../src/types';


export const ADMIN_MASTER_KEY = process.env.ADMIN_MASTER_KEY || '';


export const FELIPE_DEFAULT_PASSWORD = process.env.FELIPE_DEFAULT_PASSWORD || '';


export const MASTER_ADMIN_EMAIL = 'petrafelipe28@gmail.com';


export const STANDARD_CARGOS = [
  'Colaborador',
  'Jovem Aprendiz',
  'Analista de Dados',
  'Outro...',
];



export const SUPERIOR_CARGOS = [
  'Líder Logístico',
  'Gestor Logístico',
  'Administrador Geral de Operações'
];

export type HierarchyLevel = 1 | 2 | 3;


export function getHierarchyLevel(cargo?: string, role?: string, email?: string): HierarchyLevel {
  if (email && email.toLowerCase().trim() === MASTER_ADMIN_EMAIL) return 3;
  if (role === 'administrador') return 3;
  if (!cargo) return 1;

  const c = cargo.toLowerCase().trim();
  if (
    c === 'líder logístico' ||
    c === 'lider logistico' ||
    c.includes('lider log') ||
    c.includes('líder log') ||
    c === 'gestor logístico' ||
    c === 'gestor logistico' ||
    c.includes('gestor log') ||
    c === 'administrador geral de operações' ||
    c === 'administrador geral de operacoes' ||
    c === 'administrador de sistema logístico' ||
    c === 'administrador de sistema logistico'
  ) {
    return 3;
  }

  if (
    c.includes('líder') ||
    c.includes('lider') ||
    c.includes('supervisor') ||
    c.includes('coordenador') ||
    c.includes('gerente')
  ) {
    return 2;
  }

  return 1;
}




export function hashPassword(password: string, customSalt?: string): { hash: string; salt: string } {
  const salt = customSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password.trim(), salt, 64).toString('hex');
  return { hash, salt };
}





export function verifyPassword(password: string, hash?: string, salt?: string): boolean {
  if (!password || !hash || !salt) return false;
  try {
    const computed = crypto.scryptSync(password.trim(), salt, 64).toString('hex');
    const computedBuffer = Buffer.from(computed, 'hex');
    const targetBuffer = Buffer.from(hash, 'hex');
    if (computedBuffer.length !== targetBuffer.length) return false;
    return crypto.timingSafeEqual(computedBuffer, targetBuffer);
  } catch (err) {
    console.error('Erro na validação de hash da senha:', err);
    return false;
  }
}



  


 
export function isSuperiorRole(cargo?: string, role?: string): boolean {
  if (role === 'administrador') return true;
  if (!cargo) return false;
  const c = cargo.toLowerCase().trim();
  return (
    c === 'líder logístico' ||
    c === 'lider logistico' ||
    c.includes('lider log') ||
    c.includes('líder log') ||
    c === 'gestor logístico' ||
    c === 'gestor logistico' ||
    c.includes('gestor log') ||
    c === 'administrador geral de operações' ||
    c === 'administrador geral de operacoes' ||
    c === 'administrador de sistema logístico' ||
    c === 'administrador de sistema logistico'
  );
}


*
 

export function canViewSuperiorRoles(requester?: { cargo?: string; role?: string; email?: string } | null, adminKey?: string): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (!requester) return false;
  return getHierarchyLevel(requester.cargo, requester.role, requester.email) >= 3;
}



 
export function isMasterAuthorized(requesterEmail?: string, adminKey?: string): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (requesterEmail && requesterEmail.toLowerCase().trim() === MASTER_ADMIN_EMAIL) return true;
  return false;
}


ort function canEditUser(
  requester?: { cargo?: string; role?: string; email?: string } | null, 
  target?: { cargo?: string; role?: string; email?: string } | null,
  adminKey?: string
): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (!requester) return false;

  const reqEmail = (requester.email || '').toLowerCase().trim();
  if (reqEmail === MASTER_ADMIN_EMAIL) return true;

  const reqLevel = getHierarchyLevel(requester.cargo, requester.role, requester.email);
  

  if (reqLevel < 2) return false;

  if (target) {
    const targetEmail = (target.email || '').toLowerCase().trim();
    if (targetEmail === MASTER_ADMIN_EMAIL) return false; // Ninguém altera Felipe sem chave master
    const targetLevel = getHierarchyLevel(target.cargo, target.role, target.email);
    if (targetLevel >= 3) return false; // Nível 2 não altera Nível 3 sem chave master
  }

  return true;
}



export function sanitizeSupervisor(supervisor: Supervisor): Supervisor {
  const { id, name, email, cargo, turno, avatarColor, role, online, lastActive, createdAt, passwordHash, passwordSalt } = supervisor;
  return { id, name, email, cargo, turno, avatarColor, role, online, lastActive, createdAt, hasPassword: Boolean(passwordHash && passwordSalt) };
}

