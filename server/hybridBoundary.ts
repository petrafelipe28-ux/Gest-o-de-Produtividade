/**
 * Durable hybrid cutover boundary. Deliberately NOT connected to the live
 * runtime: activating a marker without a dual-store read path would lose history.
 * The caller supplies a Firestore transaction; no Redis or SharePoint writes.
 */
import {createHash} from 'node:crypto';
import {requireHybridCutover,type HybridCutoverEvidence} from './hybridCutoverPreflight';

export type HybridBoundary={
 version:1;state:'prepared'|'active';id:string;sourceRevision:string;
 sourceDigest:string;sourceReceiptCount:number;preparedAt:string;activatedAt:string|null;
 evidenceDigest:string;
};
type Snapshot={exists():boolean;data():unknown};
export type BoundaryTransaction={
 get(ref:unknown):Promise<Snapshot>;
 set(ref:unknown,value:HybridBoundary):void;
};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const canonical=(v:unknown):string=>{
 if(v===null||typeof v==='string'||typeof v==='boolean')return JSON.stringify(v);
 if(typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>JSON.stringify(k)+':'+canonical(x)).join(',')+'}';
 throw Error('invalid_boundary_evidence');
};
const fail=(reason:string)=>Object.assign(Error('HYBRID_BOUNDARY_BLOCKED: '+reason),{code:'HYBRID_BOUNDARY_BLOCKED',statusCode:503});
function parse(value:unknown):HybridBoundary{
 const x=value as HybridBoundary;
 if(!x||x.version!==1||!['prepared','active'].includes(x.state)||!x.id||!x.sourceRevision||
 !/^[a-f0-9]{64}$/.test(x.sourceDigest)||!/^[a-f0-9]{64}$/.test(x.evidenceDigest)||
 !Number.isSafeInteger(x.sourceReceiptCount)||x.sourceReceiptCount<0||
 !Number.isFinite(Date.parse(x.preparedAt))||
 (x.state==='active'?!Number.isFinite(Date.parse(x.activatedAt||'')):x.activatedAt!==null))throw fail('invalid_persisted_boundary');
 return x;
}
export function boundaryEvidenceDigest(evidence:HybridCutoverEvidence){return sha(canonical(evidence));}
/** The prepare phase is safe to repeat; it does not change write authority. */
export async function prepareHybridBoundary(
 tx:BoundaryTransaction,ref:unknown,evidence:HybridCutoverEvidence,preparedAt:string
):Promise<{boundary:HybridBoundary;replayed:boolean}>{
 requireHybridCutover(evidence);
 if(!Number.isFinite(Date.parse(preparedAt)))throw fail('invalid_preparation_time');
 const digest=boundaryEvidenceDigest(evidence);
 const existing=await tx.get(ref);
 if(existing.exists()){
  const prior=parse(existing.data());
  if(prior.id!==evidence.boundary.id||prior.sourceRevision!==evidence.source.journalRevision||
   prior.sourceDigest!==evidence.source.digest||prior.evidenceDigest!==digest)throw fail('boundary_conflict');
  return {boundary:prior,replayed:true};
 }
 const boundary:HybridBoundary={
  version:1,state:'prepared',id:evidence.boundary.id,
  sourceRevision:evidence.source.journalRevision,sourceDigest:evidence.source.digest,
  sourceReceiptCount:evidence.source.receiptCount,preparedAt,activatedAt:null,evidenceDigest:digest
 };
 tx.set(ref,boundary);
 return {boundary,replayed:false};
}
/**
 * Only a verified, prepared boundary can become active.
 * This is NOT a deployment switch. The runtime must independently enforce
 * dual-store recovery and writer fencing before calling this function.
 */
export async function activateHybridBoundary(
 tx:BoundaryTransaction,ref:unknown,evidence:HybridCutoverEvidence,
 guards:{dualReadPathVerified:true;writerFenced:true;recoveryTested:true}
):Promise<{boundary:HybridBoundary;replayed:boolean}>{
 requireHybridCutover(evidence);
 if(guards?.dualReadPathVerified!==true||guards?.writerFenced!==true||guards?.recoveryTested!==true)
  throw fail('runtime_guards_missing');
 const snapshot=await tx.get(ref);
 if(!snapshot.exists())throw fail('boundary_not_prepared');
 const prior=parse(snapshot.data());
 if(prior.id!==evidence.boundary.id||prior.sourceRevision!==evidence.source.journalRevision||
 prior.sourceDigest!==evidence.source.digest||prior.evidenceDigest!==boundaryEvidenceDigest(evidence))
  throw fail('boundary_conflict');
 if(prior.state==='active')return {boundary:prior,replayed:true};
 if(Date.parse(evidence.boundary.activatedAt)<Date.parse(prior.preparedAt))
  throw fail('activation_before_preparation');
 const boundary:HybridBoundary={...prior,state:'active',activatedAt:evidence.boundary.activatedAt};
 tx.set(ref,boundary);
 return {boundary,replayed:false};
}
