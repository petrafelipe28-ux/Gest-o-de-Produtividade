/** Unknown values must never silently select the legacy Redis backend. */
export function firestoreOnlyRequested(env:NodeJS.ProcessEnv=process.env):boolean {
 const value=env.FIRESTORE_ONLY;
 if(value===undefined||value===''||value==='false')return false;
 if(value==='true')return true;
 throw Object.assign(Error('FIRESTORE_ONLY_CONFIGURATION_INVALID'),{code:'FIRESTORE_ONLY_CONFIGURATION_INVALID'});
}
