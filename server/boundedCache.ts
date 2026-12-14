import {resourceBudget} from './resourceBudgetManager';
/** Bounded traversal; refuse large/unknown derived values instead of cloning them to size a cache. */
export function estimateBytes(value:unknown,max=8*1024**2){
 let bytes=0,nodes=0;const seen=new WeakSet<object>();
 const visit=(x:unknown,depth:number):boolean=>{
  if(++nodes>8192||depth>24)return false;
  if(typeof x==='string')bytes+=Buffer.byteLength(x)*2+24;
  else if(x&&typeof x==='object'){
   if(seen.has(x))return true;seen.add(x);bytes+=64;
   if(Buffer.isBuffer(x))bytes+=x.length;
   else for(const key in x){if(!Object.hasOwn(x,key))continue;bytes+=key.length*2+16;if(!visit((x as any)[key],depth+1))return false;}
  }else bytes+=16;
  return bytes<=max;
 };
 return visit(value,0)?bytes:Infinity;
}

export class BoundedCache {
 private entries=new Map<string,{value:unknown;expires:number;bytes:number}>();private bytes=0;private hits=0;private misses=0;
 constructor(readonly maxKeys=256,readonly maxBytes=8*1024**2,private now=()=>Date.now()){}
 private remove(key:string){const v=this.entries.get(key);if(!v)return 0;this.bytes-=v.bytes;this.entries.delete(key);return 1;}
 get<T=unknown>(key:string):T|undefined{const item=this.entries.get(key);if(!item||item.expires<=this.now()){this.remove(key);this.misses++;resourceBudget.noteCache(false);return undefined;}this.entries.delete(key);this.entries.set(key,item);this.hits++;resourceBudget.noteCache(true);return item.value as T;}
 set(key:string,value:unknown,ttl=1200){this.remove(key);const size=estimateBytes(value,this.maxBytes)+key.length*2;if(!Number.isFinite(size)||size>this.maxBytes||ttl<0)return false;this.entries.set(key,{value,bytes:size,expires:ttl===0?Infinity:this.now()+ttl*1000});this.bytes+=size;this.trim(this.maxKeys,this.maxBytes);return this.entries.has(key);}
 private trim(keys:number,bytes:number){for(const key of this.entries.keys()){if(this.entries.size<=keys&&this.bytes<=bytes)break;this.remove(key);}}
 reduce(critical:boolean){this.trim(critical?0:Math.floor(this.maxKeys/2),critical?0:this.maxBytes/2);}
 del(keys:string|string[]){return (Array.isArray(keys)?keys:[keys]).reduce((n,k)=>n+this.remove(k),0);}
 keys(){for(const [k,v]of this.entries)if(v.expires<=this.now())this.remove(k);return [...this.entries.keys()];}
 flushAll(){this.entries.clear();this.bytes=0;}
 getStats(){return {keys:this.keys().length,hits:this.hits,misses:this.misses,ksize:0,vsize:this.bytes,maxKeys:this.maxKeys,maxBytes:this.maxBytes};}
}
