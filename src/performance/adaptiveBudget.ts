// A browser can expose its JS heap limit, not free system RAM or VRAM.
// Once pressure is observed, keep optional allocations disabled for this job.
// No polling, GC forcing, memory probes or additional inference retries.
export type AdaptiveBudgetReason='heap-limit'|'allocation-failure';
export type AdaptiveBudgetSnapshot={
 auxiliaryAllowed:boolean;reason:AdaptiveBudgetReason|null;
 observedHeapRatio:number|null;peakHeapRatio:number|null;
};
export const HEAP_PRESSURE_RATIO=0.90;
export function readMainThreadHeapRatio():number|null{
 try{
  const heap=(typeof performance==='undefined'?undefined:performance as Performance&{memory?:{usedJSHeapSize?:number;jsHeapSizeLimit?:number}})?.memory;
  const used=heap?.usedJSHeapSize,limit=heap?.jsHeapSizeLimit;
  return typeof used==='number'&&Number.isFinite(used)&&used>=0&&typeof limit==='number'&&Number.isFinite(limit)&&limit>0
   ?Math.min(1,used/limit):null;
 }catch{return null}
}
export class AdaptiveBudget{
 private reason:AdaptiveBudgetReason|null=null;
 private last:number|null=null;
 private peak:number|null=null;
 reset(){this.reason=null;this.last=null;this.peak=null}
 observe(ratio:number|null):boolean{
  this.last=typeof ratio==='number'&&Number.isFinite(ratio)&&ratio>=0&&ratio<=1?ratio:null;
  if(this.last!==null)this.peak=Math.max(this.peak??0,this.last);
  if(this.reason===null&&this.last!==null&&this.last>=HEAP_PRESSURE_RATIO){this.reason='heap-limit';return true}
  return false;
 }
 allocationFailure():boolean{
  if(this.reason==='allocation-failure')return false;
  this.reason='allocation-failure';return true;
 }
 snapshot():AdaptiveBudgetSnapshot{
  return {auxiliaryAllowed:this.reason===null,reason:this.reason,observedHeapRatio:this.last,peakHeapRatio:this.peak};
 }
}
