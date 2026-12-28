/** Read-only validation of the administrative bootstrap for a fresh Firestore database.
 * This is intentionally separate from historical migration certificates. */
export interface FreshBootstrapSupervisor {
  id: string;
  name: string;
  email: string;
  role: string;
  passwordHash: string;
  passwordSalt: string;
  [key: string]: unknown;
}
export interface FreshBootstrapMarker { version: number; supervisorId: string }
export interface FreshBootstrapReader {
  marker(): Promise<FreshBootstrapMarker | null>;
  supervisor(id: string): Promise<FreshBootstrapSupervisor | null>;
}
export async function readFreshBootstrap(reader: FreshBootstrapReader): Promise<FreshBootstrapSupervisor> {
  // Never substitute a demo/default account when the marker is absent.
  const marker = await reader.marker();
  if (!marker || marker.version !== 1 || typeof marker.supervisorId !== 'string' ||
      !/^sup_bootstrap_[a-f0-9]{64}$/.test(marker.supervisorId)) {
    throw Object.assign(new Error('FIRESTORE_BOOTSTRAP_REQUIRED'), {code:'FIRESTORE_BOOTSTRAP_REQUIRED'});
  }
  const supervisor = await reader.supervisor(marker.supervisorId);
  if (!supervisor || supervisor.id !== marker.supervisorId || supervisor.role !== 'administrador' ||
      typeof supervisor.name !== 'string' || !supervisor.name.trim() ||
      typeof supervisor.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supervisor.email) ||
      typeof supervisor.passwordHash !== 'string' || !supervisor.passwordHash ||
      typeof supervisor.passwordSalt !== 'string' || !supervisor.passwordSalt) {
    throw Object.assign(new Error('FIRESTORE_BOOTSTRAP_INCONSISTENT'), {code:'FIRESTORE_BOOTSTRAP_INCONSISTENT'});
  }
  return supervisor;
}
