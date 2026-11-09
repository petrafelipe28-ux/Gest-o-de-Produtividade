import crypto from 'node:crypto';
import { Supervisor } from '../src/types';

// Chave Mestra Administrativa oficial do sistema CD Logistics
export const ADMIN_MASTER_KEY = process.env.ADMIN_MASTER_KEY || crypto.randomBytes(32).toString('hex');

// Senha padrão/inicial da conta master de Felipe Petra
export const BOOTSTRAP_ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD || crypto.randomBytes(32).toString('hex');

// E-mail oficial do Gestor Logístico e Administrador Geral
export const MASTER_ADMIN_EMAIL = 'petrafelipe28@gmail.com';

// Funções Padrão do CD (visíveis para todos os níveis operacionais)
export const STANDARD_CARGOS = [
  'Colaborador',
  'Jovem Aprendiz',
  'Analista de Dados',
  'Outro...',
];


// Funções de Nível Superior (Estritamente restritas e exclusivas para Gestor / Master)
export const SUPERIOR_CARGOS = [
  'Líder Logístico',
  'Gestor Logístico',
  'Administrador Geral de Operações'
];

export type HierarchyLevel = 1 | 2 | 3;
// Nível 1: Operacional (Jovem Aprendiz, Colaborador, Analista, Encarregado, Outro) -> apenas visualização e lançamento
// Nível 2: Liderança / Supervisão (Supervisor, Líder Operacional, Líder de Turno, Coordenador, Gerente) -> gestão operacional
// Nível 3: Gestão Superior / Master (Líder Logístico, Gestor Logístico, Administrador Geral, Felipe Petra, ou autorização Master)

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

/**
 * Gera hash criptográfico seguro com salting usando scrypt nativo do Node.js
 */
export function hashPassword(password: string, customSalt?: string): { hash: string; salt: string } {
  const salt = customSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password.trim(), salt, 64).toString('hex');
  return { hash, salt };
}

/**
 * Validação com comparação constante no tempo para mitigar timing attacks
 */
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

/**
 * Verifica se a função solicitada é de Nível Superior (Exclusiva do Felipe / Master)
 */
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

/**
 * Verifica se o usuário autenticado ou autorização possui nível para visualizar/atribuir funções superiores
 */
export function canViewSuperiorRoles(requester?: { cargo?: string; role?: string; email?: string } | null, adminKey?: string): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (!requester) return false;
  return getHierarchyLevel(requester.cargo, requester.role, requester.email) >= 3;
}

/**
 * Verifica se quem está requisitando possui autorização de Gestor Logístico ou chave mestra
 */
export function isMasterAuthorized(requesterEmail?: string, adminKey?: string): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (requesterEmail && requesterEmail.toLowerCase().trim() === MASTER_ADMIN_EMAIL) return true;
  return false;
}

/**
 * Verifica se o solicitante possui permissão para editar informações de outro colaborador
 */
export function canEditUser(
  requester?: { cargo?: string; role?: string; email?: string } | null, 
  target?: { cargo?: string; role?: string; email?: string } | null,
  adminKey?: string
): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (!requester) return false;

  const reqEmail = (requester.email || '').toLowerCase().trim();
  if (reqEmail === MASTER_ADMIN_EMAIL) return true;

  const reqLevel = getHierarchyLevel(requester.cargo, requester.role, requester.email);
  // Funcionários comuns (Nível 1) não podem editar outros colaboradores
  if (reqLevel < 2) return false;

  if (target) {
    const targetEmail = (target.email || '').toLowerCase().trim();
    if (targetEmail === MASTER_ADMIN_EMAIL) return false; // Ninguém altera Felipe sem chave master
    const targetLevel = getHierarchyLevel(target.cargo, target.role, target.email);
    if (targetLevel >= 3) return false; // Nível 2 não altera Nível 3 sem chave master
  }

  return true;
}

/**
 * Remove dados sensíveis (hash e salt) antes de devolver qualquer perfil para a interface
 */
export function sanitizeSupervisor(supervisor: Supervisor): Supervisor {
  const { passwordHash, passwordSalt, ...rest } = supervisor;
  return {
    ...rest,
    hasPassword: Boolean(passwordHash && passwordSalt)
  };
}


export function isValidAdminKey(key: unknown): boolean {
  if (!process.env.ADMIN_MASTER_KEY || typeof key !== 'string') return false;
  const supplied = Buffer.from(key.trim());
  const expected = Buffer.from(ADMIN_MASTER_KEY);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
