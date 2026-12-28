// Synthetic value only. Never print the environment variable or its hash.
const expected=[65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,32,36,37,193,937,55357,56594,32,32];
const value=process.env.CD_MIGRATION_ARCHIVE_PASSWORD;
if(typeof value!=='string'||value.length!==expected.length||expected.some((code,i)=>value.charCodeAt(i)!==code)){
 console.error('synthetic_password_transport_failed');process.exitCode=1;
}else console.log('synthetic_password_transport_ok');
