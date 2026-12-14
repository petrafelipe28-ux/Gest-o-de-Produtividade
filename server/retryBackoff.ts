// Automatic recovery only. Critical/manual writes are never throttled here.
export class RetryBackoff {
 private failures=0;
 private until=0;
 private readonly baseMs:number;
 private readonly capMs:number;
 private readonly clock:()=>number;
 constructor(baseMs:number,capMs:number,clock=Date.now){this.baseMs=baseMs;this.capMs=capMs;this.clock=clock;}
 ready(){return this.clock()>=this.until;}
 success(){this.failures=0;this.until=0;}
 failure(){this.failures=Math.min(this.failures+1,20);const delay=Math.min(this.capMs,this.baseMs*2**(this.failures-1));this.until=this.clock()+delay;return delay;}
}
