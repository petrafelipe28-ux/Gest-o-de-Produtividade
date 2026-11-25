export const MASTER_ADMIN_EMAIL = 'petrafelipe28@gmail.com';



export function getHierarchyLevel(cargo?: string, role?: string, email?: string): number {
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
  ) return 3;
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

export function isSuperiorUser(cargo?: string, role?: string, email?: string): boolean {
  return getHierarchyLevel(cargo, role, email) >= 2;
}

export function isMasterOrAdmin(cargo?: string, role?: string, email?: string): boolean {
  return getHierarchyLevel(cargo, role, email) === 3;
}
