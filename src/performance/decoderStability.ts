import type {DecoderTrace} from './decoderTrace';

// ENGINE-07: classify sustained session latency, not individual cold/cache
// initialization calls. All times are observed wall time, not GPU kernel time.
export const DECODER_SLOW_MS=250;
export const DECODER_MIN_STEADY_CALLS=24;
export type DecoderHealth={generation:number;visibility:string;calls:number;medianMs:number;slowFraction:number;degraded:boolean};
export function decoderHealth(trace:DecoderTrace|undefined):DecoderHealth|null{
 if(!trace?.sessionHookAvailable||trace.dropped!==0)return null;
 const h=trace.host;
 if(!h||h.visibilityDropped!==0||h.visibilityChanges.length!==0||h.visibilityStart!==h.visibilityEnd||
  (h.visibilityStart!=='visible'&&h.visibilityStart!=='hidden')||h.renderStart!=='static'||h.renderEnd!=='static'||h.renderDropped!==0||(h.renderChanges?.length??0)!==0)return null;
 // Require the observed steady KV-cache signature and one measured ONNX
 // call. Unknown/new cache layouts are not eligible for automatic recovery.
 const timings=trace.calls.filter(c=>c[2]===1&&c[3]!==null&&c[5]>0&&c[6]>0).map(c=>c[3]!);
 if(timings.length<DECODER_MIN_STEADY_CALLS||timings.length<trace.calls.length*.8||timings.some(ms=>!Number.isFinite(ms)||ms<0))return null;
 timings.sort((a,b)=>a-b);
 const medianMs=timings[Math.floor((timings.length-1)/2)];
 const slowFraction=timings.filter(ms=>ms>=DECODER_SLOW_MS).length/timings.length;
 return {generation:h.generation,visibility:h.visibilityStart,calls:timings.length,medianMs,slowFraction,degraded:medianMs>=DECODER_SLOW_MS&&slowFraction>=.7};
}
export class DecoderStabilityGuard{
 private previous:DecoderHealth|null=null;
 private attempted=false;
 observe(health:DecoderHealth|null,remainingWindows:number):boolean{
  const prev=this.previous;this.previous=health;
  if(this.attempted||!health?.degraded||!prev?.degraded||health.generation!==prev.generation||
   health.visibility!==prev.visibility||remainingWindows<2)return false;
  this.attempted=true;return true;
 }
 resetSequence(){this.previous=null}
}
