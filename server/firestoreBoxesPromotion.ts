import {createHash} from 'node:crypto';
import {recoverCompactCaixas} from './compactCaixasRecovery.ts';
import {buildPartitionedSnapshot,recoverBoxesSnapshot} from './launchSnapshotRecovery.ts';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const sort=(value:any):any=>Array.isArray(value)?value.map(sort):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,sort(value[k])])):value;
const stable=(value:unknown)=>JSON.stringify(sort(value));
type Reader={read(path:string):Promise<any|null>};
type Transaction={read(path:string):Promise<any|null>;create(path:string,value:unknown):void};
export type PromotionStore=Reader&{transaction<T>(fn:(tx:Transaction)=>Promise<T>):Promise<T>};

/** Compiles only immutable candidate box snapshots. It never constructs authority or operational records. */
export async function planCompactBoxPromotion(reader:Reader,id:string,overlayReceipts:number){
 if(!/^[a-f0-9]{64}$/.test(id)||!Number.isSafeInteger(overlayReceipts)||overlayReceipts<0)throw Error('PROMOTION_INVALID_ARGUMENT');
 const prefix=`_migration_compact_caixas/${id}`,manifest=await reader.read(prefix);
 if(!manifest||manifest.digest!==id)throw Error('PROMOTION_SOURCE_MISSING');
 const parts:any[]=[];
 const recovered=await recoverCompactCaixas(manifest,async index=>{
  const part=await reader.read(`${prefix}-p${index}`);if(!part)throw Error('PROMOTION_SOURCE_PART_MISSING');parts.push(part);return part;
 },overlayReceipts);
 for(const row of recovered.items){
  if(row.id.includes('/')||row.id==='.'||row.id==='..'||/^__.*__$/.test(row.id)||Buffer.byteLength(row.id)>1500)
   throw Error('PROMOTION_INVALID_BOX_ID');
 }
 const revision='1:'+hash(stable(recovered.items));
 const snapshot=buildPartitionedSnapshot(recovered.items,'boxes',1,revision);
 await recoverBoxesSnapshot(snapshot.manifest,async index=>snapshot.parts[index]);
 // Bound the final transaction that rechecks every source and candidate part.
 const bytes=Buffer.byteLength(stable([manifest,...parts,snapshot.manifest,...snapshot.parts]));
 const verificationDocuments=parts.length+snapshot.parts.length+2;
 const verificationWithinLimit=verificationDocuments<=400&&bytes<=8_000_000;
 const sourceBytes=Buffer.byteLength(stable([manifest,...parts]));
 const candidateBytes=Buffer.byteLength(stable([snapshot.manifest,...snapshot.parts]));
 const largestSourcePartBytes=Math.max(...parts.map(part=>Buffer.byteLength(stable(part))));
 const largestCandidatePartBytes=Math.max(...snapshot.parts.map(part=>Buffer.byteLength(stable(part))));
 // Dry-run must report measured limits rather than hiding them behind an exception.
 // Publication still fails closed until a scalable atomic verification strategy exists.
 return {source:{manifest,parts,overlayReceipts},snapshot,report:{input:recovered.items.length,output:snapshot.manifest.count,rejected:0,divergences:0,sourceDigest:id,snapshotDigest:snapshot.manifest.digest,parts:snapshot.parts.length,verificationBytes:bytes,verificationDocuments,verificationWithinLimit,sourceBytes,candidateBytes,largestSourcePartBytes,largestCandidatePartBytes,authorityPublished:false}};
}

/** Emulator caller only: immutable create-only parts, then a transaction verifies both
 * source and candidate and creates the manifest. It does not publish an authority. */
export async function publishBoxCandidate(store:PromotionStore,plan:Awaited<ReturnType<typeof planCompactBoxPromotion>>){
 // Never trust a caller-supplied report flag to authorize a transaction.
 const actualBytes=Buffer.byteLength(stable([plan.source.manifest,...plan.source.parts,plan.snapshot.manifest,...plan.snapshot.parts]));
 const actualDocuments=plan.source.parts.length+plan.snapshot.parts.length+2;
 if(actualBytes>8_000_000||actualDocuments>400||!plan.report.verificationWithinLimit)throw Error('PROMOTION_ATOMIC_VERIFICATION_LIMIT');
 // Reject modified plans before any write, independently of the dry-run report.
 const sourceRows=await recoverCompactCaixas(plan.source.manifest,async index=>{
  const part=plan.source.parts[index];if(!part)throw Error('PROMOTION_SOURCE_PART_MISSING');return part;
 },plan.source.overlayReceipts);
 const expectedRevision='1:'+hash(stable(sourceRows.items));
 const expectedSnapshot=buildPartitionedSnapshot(sourceRows.items,'boxes',1,expectedRevision);
 if(stable(expectedSnapshot.manifest)!==stable(plan.snapshot.manifest)||
    stable(expectedSnapshot.parts)!==stable(plan.snapshot.parts))throw Error('PROMOTION_PLAN_DIVERGENCE');
 const source=`_migration_compact_caixas/${plan.source.manifest.digest}`;
 const target=`_canonical_caixas_snapshots/${plan.snapshot.manifest.digest}`;
 // Reject an existing incompatible manifest before creating any candidate parts.
 // An interrupted candidate may have parts without a manifest; those are verified below.
 const existingManifest=await store.read(target);
 if(existingManifest&&stable(existingManifest)!==stable(plan.snapshot.manifest))throw Error('PROMOTION_DESTINATION_CONFLICT');
 for(let i=0;i<plan.snapshot.parts.length;i++){
  const path=`${target}-p${i}`,part=plan.snapshot.parts[i];
  await store.transaction(async tx=>{const current=await tx.read(path);if(current&&stable(current)!==stable(part))throw Error('PROMOTION_DESTINATION_CONFLICT');if(!current)tx.create(path,part);});
 }
 await store.transaction(async tx=>{
  const sourcePaths=[source,...plan.source.parts.map((_,i)=>`${source}-p${i}`)];
  const targetPaths=[target,...plan.snapshot.parts.map((_,i)=>`${target}-p${i}`)];
  const values=await Promise.all([...sourcePaths,...targetPaths].map(path=>tx.read(path)));
  const expectedSource=[plan.source.manifest,...plan.source.parts],expectedTarget=[plan.snapshot.manifest,...plan.snapshot.parts];
  if(expectedSource.some((item,i)=>stable(values[i])!==stable(item)))throw Error('PROMOTION_SOURCE_CHANGED');
  const current=values.slice(sourcePaths.length);
  if(current.slice(1).some((item,i)=>stable(item)!==stable(expectedTarget[i+1])))throw Error('PROMOTION_DESTINATION_INCOMPLETE');
  if(current[0]&&stable(current[0])!==stable(expectedTarget[0]))throw Error('PROMOTION_DESTINATION_CONFLICT');
  if(!current[0])tx.create(target,expectedTarget[0]);
 });
 return plan.report;
}

/** Emulator-only scalable candidate publisher. Each transaction reads at most one
 * source part and one destination part; no migration authority is issued.
 * This stages parts without publishing a canonical manifest or authority. */
export async function publishBoxCandidateScalable(store:PromotionStore,plan:Awaited<ReturnType<typeof planCompactBoxPromotion>>){
 const sourceRows=await recoverCompactCaixas(plan.source.manifest,async index=>{
  const part=plan.source.parts[index];if(!part)throw Error('PROMOTION_SOURCE_PART_MISSING');return part;
 },plan.source.overlayReceipts);
 const expected=buildPartitionedSnapshot(sourceRows.items,'boxes',1,'1:'+hash(stable(sourceRows.items)));
 if(stable(expected.manifest)!==stable(plan.snapshot.manifest)||stable(expected.parts)!==stable(plan.snapshot.parts))
  throw Error('PROMOTION_PLAN_DIVERGENCE');
 const source='_migration_compact_caixas/'+plan.source.manifest.digest;
 const target='_canonical_caixas_snapshots/'+plan.snapshot.manifest.digest;
 const existing=await store.read(target);
 // A previously published canonical manifest requires a separate authority audit.
 // Staging must not silently accept or legitimize it, even if content matches.
 if(existing)throw Error(stable(existing)===stable(plan.snapshot.manifest)?'PROMOTION_CANONICAL_MANIFEST_PRESENT':'PROMOTION_DESTINATION_CONFLICT');
 // Verify source metadata too: individual checksums do not protect a mutated
 // root manifest. This is still not a global read lock or atomic freeze.
 await store.transaction(async tx=>{
  if(stable(await tx.read(source))!==stable(plan.source.manifest))
   throw Error('PROMOTION_SOURCE_CHANGED');
 });
 // Verify each source part in its own bounded transaction.
 for(let i=0;i<plan.source.parts.length;i++){
  const path=source+'-p'+i,expectedPart=plan.source.parts[i];
  if(Buffer.byteLength(stable(expectedPart))>500000)throw Error('PROMOTION_PART_TOO_LARGE');
  await store.transaction(async tx=>{
   if(stable(await tx.read(path))!==stable(expectedPart))throw Error('PROMOTION_SOURCE_CHANGED');
  });
 }
 // Create immutable destination parts with create-only semantics, idempotently.
 for(let i=0;i<plan.snapshot.parts.length;i++){
  const path=target+'-p'+i,part=plan.snapshot.parts[i];
  if(Buffer.byteLength(stable(part))>500000)throw Error('PROMOTION_PART_TOO_LARGE');
  await store.transaction(async tx=>{
   const current=await tx.read(path);
   if(current&&stable(current)!==stable(part))throw Error('PROMOTION_DESTINATION_CONFLICT');
   if(!current)tx.create(path,part);
  });
 }
 // A source manifest changed during staging must never be treated as verified.
 if(stable(await store.read(source))!==stable(plan.source.manifest))
  throw Error('PROMOTION_SOURCE_CHANGED');
 // Recheck every part after staging; a partial failure leaves no manifest.
 // This detects changes during staging but does not make mutable source parts
 // atomic with manifest creation. Production requires immutable source evidence.
 for(let i=0;i<plan.source.parts.length;i++)
  if(stable(await store.read(source+'-p'+i))!==stable(plan.source.parts[i]))throw Error('PROMOTION_SOURCE_CHANGED');
 for(let i=0;i<plan.snapshot.parts.length;i++)
  if(stable(await store.read(target+'-p'+i))!==stable(plan.snapshot.parts[i]))throw Error('PROMOTION_DESTINATION_INCOMPLETE');
 // A second manifest check detects modifications during the final part scan.
 // It cannot establish global atomicity or rule out ABA mutations.
 if(stable(await store.read(source))!==stable(plan.source.manifest))
  throw Error('PROMOTION_SOURCE_CHANGED');
 if(await store.read(target))throw Error('PROMOTION_CANONICAL_MANIFEST_PRESENT');
 // Fail closed: independent bounded transactions cannot prove source immutability
 // between the last part read and a canonical manifest commit. Stage parts only.
 // A separately designed atomic finalizer or externally enforceable immutable
 // source proof is required before this candidate can become canonical.
 return {...plan.report,publicationStrategy:'bounded_per_part',publicationStatus:'staged_unverified',authorityPublished:false};
}
