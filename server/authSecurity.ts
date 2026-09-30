import crypto from 'node:crypto';
import { Supervisor } from '../src/types';

// Chave Mestra Administrativa oficial do sistema CD Logistics
export const ADMIN_MASTER_KEY = 'Vdaxis2018';

// Senha padrão/inicial da conta master de Felipe Petra
export const FELIPE_DEFAULT_PASSWORD = 'Oboti132';

// E-mail oficial do Gestor Logístico e Administrador Geral
export const MASTER_ADMIN_EMAIL = 'petrafelipe28@gmail.com';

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
 * Funções superiores: 'Gestor Logístico' e 'Administrador Geral de Operações' (role: 'administrador')
 */
export function isSuperiorRole(cargo?: string, role?: string): boolean {
  if (role === 'administrador') return true;
  if (!cargo) return false;
  const c = cargo.toLowerCase().trim();
  return (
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
 * Verifica se quem está requisitando possui autorização de Gestor Logístico ou chave mestra
 */
export function isMasterAuthorized(requesterEmail?: string, adminKey?: string): boolean {
  if (adminKey && adminKey.trim() === ADMIN_MASTER_KEY) return true;
  if (requesterEmail && requesterEmail.toLowerCase().trim() === MASTER_ADMIN_EMAIL) return true;
  return false;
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
