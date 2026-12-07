import {caixaAliases} from './caixaLookupIndex';
type Row={caixa:string;pedido?:string;data:string};
type Match=(a:string|undefined,b:string|undefined)=>boolean;
export class LaunchIndex<T extends Row>{
 private source:readonly T[]|null=null;
 private indexed=0;
 private boxes=new Map<string,number[]>();
 private orders=new Map<string,number[]>();
 private codes=new Set<string>();
 private sorted:T[]|null=null;
 invalidate(){this.source=null;this.indexed=0;this.boxes.clear();this.orders.clear();this.codes.clear();this.sorted=null;}
 sync(rows:readonly T[]){
  if(this.source!==rows||rows.length<this.indexed){this.invalidate();this.source=rows;}
  if(this.indexed===rows.length)return;
  for(let i=this.indexed;i<rows.length;i++){
   const row=rows[i];this.codes.add(row.caixa.trim().toUpperCase());
   for(const [map,value] of [[this.boxes,row.caixa],[this.orders,row.pedido]] as const){
    for(const key of new Set(caixaAliases(value||''))){
     const positions=map.get(key);if(positions)positions.push(i);else map.set(key,[i]);
    }
   }
  }
  this.indexed=rows.length;this.sorted=null;
 }
 candidates(rows:readonly T[],codes:readonly (string|undefined)[]):T[]{
  this.sync(rows);const positions=new Set<number>();
  for(const code of codes)for(const key of caixaAliases(code||'')){
   for(const map of [this.boxes,this.orders])for(const i of map.get(key)||[])positions.add(i);
  }
  return [...positions].sort((a,b)=>a-b).map(i=>rows[i]);
 }
 duplicate(rows:readonly T[],caixa:string,pedido:string,kc:string|undefined,kp:string|undefined,match:Match):T|undefined{
  return this.candidates(rows,[caixa,pedido,kc,kp]).find(l=>{
   const lc=l.caixa.trim().toUpperCase(),lp=l.pedido?l.pedido.trim().toUpperCase():'';
   return match(caixa,lc)||!!(kc&&match(kc,lc))||!!(pedido&&match(pedido,lp))||!!(kp&&match(kp,lp))||
    match(caixa,lp)||!!(pedido&&match(pedido,lc))||!!(kc&&match(kc,lp))||!!(kp&&match(kp,lc));
  });
 }
 separatedCodes(rows:readonly T[]):ReadonlySet<string>{this.sync(rows);return this.codes;}
 ordered(rows:readonly T[]):T[]{
  this.sync(rows);
  if(!this.sorted)this.sorted=rows.map(row=>({row,time:Date.parse(row.data)})).sort((a,b)=>b.time-a.time).map(x=>x.row);
  return this.sorted.slice();
 }
}
export class BoxStatsIndex<T extends {caixa:string}>{
 private source:readonly T[]|null=null;
 private revision=-1;
 private counts=new Map<string,number>();
 count(rows:readonly T[],revision:number,separated:ReadonlySet<string>):number{
  if(rows!==this.source||revision!==this.revision){
   this.counts.clear();for(const row of rows){const key=row.caixa.trim().toUpperCase();this.counts.set(key,(this.counts.get(key)||0)+1);}
   this.source=rows;this.revision=revision;
  }
  let count=0;for(const code of separated)count+=this.counts.get(code)||0;return count;
 }
}
