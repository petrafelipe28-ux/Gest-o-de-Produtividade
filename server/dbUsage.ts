type Counters={calls:number;reads:number;writes:number;skipped:number;bytes:number};
const startedAt=new Date().toISOString();
const counters=new Map<string,Counters>();
export function recordDbUsage(routine:string,delta:Partial<Counters>={}){
  const c=counters.get(routine)||{calls:0,reads:0,writes:0,skipped:0,bytes:0};
  c.calls+=delta.calls??1;c.reads+=delta.reads??0;c.writes+=delta.writes??0;c.skipped+=delta.skipped??0;c.bytes+=delta.bytes??0;
  counters.set(routine,c);
}
export function getDbUsage(){return {startedAt,scope:'processo atual; rotinas instrumentadas; não corresponde à cobrança dos provedores',rows:[...counters].map(([routine,c])=>({routine,...c})).sort((a,b)=>a.routine.localeCompare(b.routine))};}
