import {createOperationalRepository} from './firestoreOperationalRepository.ts';
import {createAtomicAdministrativeRemoval} from './firestoreAtomicAdministrativeRemoval.ts';
import {inspectAdministrativeReceiptLedger,buildAdministrativeRemovalReadinessReport} from './firestoreAdministrativeReceiptPreflight.ts';

type Repository=ReturnType<typeof createOperationalRepository>;
type RemovalInput=Parameters<ReturnType<typeof createAtomicAdministrativeRemoval>['remove']>[0];

/** Staging-only connection point. Production administrative route stays fail-closed. */
export function createProtectedAdministrativeRemoval(repository:Repository){
 return {
  async report(){
   return inspectAdministrativeReceiptLedger(repository);
  },
  async readinessReport(){
   return buildAdministrativeRemovalReadinessReport(repository);
  },
  async remove(input:RemovalInput,options:{stagingAuthorized:boolean;sharePointReady:boolean}){
   if(!options?.stagingAuthorized)throw Error('FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY');
   const report=await inspectAdministrativeReceiptLedger(repository);
   if(!report.compatible)throw Error('FIRESTORE_OPERATIONAL_RECEIPT_PREFLIGHT_FAILED');
   if(!options.sharePointReady)throw Error('FIRESTORE_OPERATIONAL_SHAREPOINT_NOT_READY');
   return createAtomicAdministrativeRemoval(repository).remove(input);
  }
 };
}
