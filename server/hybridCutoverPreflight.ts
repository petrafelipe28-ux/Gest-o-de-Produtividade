// Pure, fail-closed preflight for a future hybrid cutover.
// No network access, credentials, Redis/Firestore writes, or implicit activation.
export class HybridCutoverBlocked extends Error {
  constructor(public readonly blockers: readonly string[]) {
    super('HYBRID_CUTOVER_BLOCKED: '+blockers.join(', '));
    this.name='HybridCutoverBlocked';
  }
}
export type HybridCutoverEvidence={
  version:1;
  source:{journalRevision:string;receiptCount:number;frozenAt:string;digest:string};
  destination:{project:string;database:string;verifiedAt:string;canonicalBoxes:boolean;canonicalUsers:boolean};
  boundary:{id:string;sourceRevision:string;activatedAt:string;durable:true};
  replay:{tested:true;restartTested:true;duplicateTested:true};
  historical:{checkpointStore:'firestore';reconcilerVersion:string;dryRunPassed:true};
  quota:{verified:true;reservedWrites:number;estimatedWrites:number};
};
const sha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const time=(s:unknown)=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&/^\d{4}-\d{2}-\d{2}T/.test(s);
export function inspectHybridCutover(e:unknown, env:Record<string,string|undefined>={}){
  const x=e as Partial<HybridCutoverEvidence>|null;
  const blockers:string[]=[];
  if(x?.version!==1)blockers.push('evidence_version');
  if(!x?.source||!/^\d+$/.test(x.source.journalRevision)||!Number.isSafeInteger(x.source.receiptCount)||x.source.receiptCount<0||!time(x.source.frozenAt)||!sha(x.source.digest))blockers.push('source_unverified');
  if(x?.destination?.project!=='cd-produtividade'||x.destination.database!=='(default)'||!time(x.destination.verifiedAt)||x.destination.canonicalBoxes!==true||x.destination.canonicalUsers!==true)blockers.push('destination_unverified');
  if(!x?.boundary||!sha(x.boundary.id)||x.boundary.sourceRevision!==x.source?.journalRevision||!time(x.boundary.activatedAt)||x.boundary.durable!==true)blockers.push('boundary_not_durable');
  if(x?.replay?.tested!==true||x.replay.restartTested!==true||x.replay.duplicateTested!==true)blockers.push('replay_unverified');
  if(x?.historical?.checkpointStore!=='firestore'||!x.historical.reconcilerVersion||x.historical.dryRunPassed!==true)blockers.push('history_reconciler_unverified');
  if(x?.quota?.verified!==true||!Number.isSafeInteger(x.quota.reservedWrites)||!Number.isSafeInteger(x.quota.estimatedWrites)||x.quota.reservedWrites<x.quota.estimatedWrites||x.quota.estimatedWrites<0)blockers.push('quota_unverified');
  if(x?.source&&x?.boundary&&time(x.source.frozenAt)&&time(x.boundary.activatedAt)&&Date.parse(x.boundary.activatedAt)<Date.parse(x.source.frozenAt))blockers.push('boundary_before_freeze');
  if(env.REDIS_PRIMARY_TEMPORARY==='true')blockers.push('redis_still_primary');
  if(env.FIRESTORE_BACKEND_TARGET&&env.FIRESTORE_BACKEND_TARGET!=='cd-produtividade')blockers.push('wrong_target');
  return {ready:blockers.length===0,blockers};
}
export function requireHybridCutover(e:unknown,env:Record<string,string|undefined>={}):HybridCutoverEvidence{
  const report=inspectHybridCutover(e,env);
  if(!report.ready)throw new HybridCutoverBlocked(report.blockers);
  return e as HybridCutoverEvidence;
}
