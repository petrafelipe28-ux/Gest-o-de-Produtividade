/** Fail closed until a durable boundary, dual-source recovery and writer
 * fencing are all implemented and verified. A flag alone grants no authority. */
export function assertHybridOperationReady(env:NodeJS.ProcessEnv=process.env):void {
 const value=env.CD_HYBRID_ENABLED;
 if(value===undefined||value===''||value==='false')return;
 if(value==='true')throw Object.assign(Error('HYBRID_OPERATION_NOT_READY'),{code:'HYBRID_OPERATION_NOT_READY',statusCode:503});
 throw Object.assign(Error('HYBRID_CONFIGURATION_INVALID'),{code:'HYBRID_CONFIGURATION_INVALID',statusCode:503});
}
