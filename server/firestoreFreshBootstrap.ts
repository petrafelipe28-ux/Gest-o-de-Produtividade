import {createHash} from 'node:crypto';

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
export type FreshBootstrapMarker =
  | {version:1;supervisorId:string}
  | {version:2;supervisorId:string;origin:'existing_supervisor_roster_v1';identityDigest:string};
export interface FreshBootstrapReader {
  marker(): Promise<FreshBootstrapMarker | null>;
  supervisor(id: string): Promise<FreshBootstrapSupervisor | null>;
}

function validSupervisor(value:FreshBootstrapSupervisor|null,id:string):value is FreshBootstrapSupervisor {
 return !!value&&value.id===id&&value.role==='administrador'&&
  typeof value.name==='string'&&!!value.name.trim()&&
  typeof value.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)&&
  typeof value.passwordHash==='string'&&!!value.passwordHash&&
  typeof value.passwordSalt==='string'&&!!value.passwordSalt;
}

/** Locks the existing administrator's credentials and identity to a marker.
 * Does not expose plaintext passwords; any later edit requires an explicit re-bootstrap. */
export function existingSupervisorBootstrapDigest(supervisor:FreshBootstrapSupervisor):string {
 if(!validSupervisor(supervisor,supervisor.id))throw Error('FIRESTORE_BOOTSTRAP_INCONSISTENT');
 return createHash('sha256').update(JSON.stringify([
   'existing_supervisor_roster_v1',supervisor.id,supervisor.name,
   supervisor.email.trim().toLowerCase(),supervisor.role,
   supervisor.passwordHash,supervisor.passwordSalt
 ])).digest('hex');
}

export async function readFreshBootstrap(reader: FreshBootstrapReader): Promise<FreshBootstrapSupervisor> {
 // Never substitute a demo/default account when the marker is absent.
 const marker = await reader.marker();
 const isFresh=marker?.version===1&&typeof marker.supervisorId==='string'&&
   /^sup_bootstrap_[a-f0-9]{64}$/.test(marker.supervisorId);
 const isExisting=marker?.version===2&&marker.origin==='existing_supervisor_roster_v1'&&
   typeof marker.supervisorId==='string'&&
   /^[A-Za-z0-9_-]{1,128}$/.test(marker.supervisorId)&&
   typeof marker.identityDigest==='string'&&/^[a-f0-9]{64}$/.test(marker.identityDigest);
 if(!isFresh&&!isExisting){
   throw Object.assign(new Error('FIRESTORE_BOOTSTRAP_REQUIRED'), {code:'FIRESTORE_BOOTSTRAP_REQUIRED'});
 }
 const supervisor = await reader.supervisor(marker.supervisorId);
 if(!validSupervisor(supervisor,marker.supervisorId)||
    (isExisting&&existingSupervisorBootstrapDigest(supervisor)!==marker.identityDigest)){
   throw Object.assign(new Error('FIRESTORE_BOOTSTRAP_INCONSISTENT'), {code:'FIRESTORE_BOOTSTRAP_INCONSISTENT'});
 }
 return supervisor;
}
