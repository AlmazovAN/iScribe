import type {DecoderHealth} from './decoderStability';
// D-03 AUTO: max mode authorizes a bounded trial, not a claim that free RAM
// is sufficient. Chromium deviceMemory is rounded installed RAM. A supplied
// operator headroom measurement is respected; absence is explicitly unknown.
export type OverlapDecision='disabled'|'ineligible-job'|'mode'|'backend'|'device-hints'|'headroom'|'pcm-limit'|'cache'|'admitted';
export type OverlapAdmission={enabled:boolean;eligible:boolean;maxMode:boolean;webgpu:boolean;deviceMemoryGiB:number|null;logicalProcessors:number|null;availableMiB:number|null;pcmBytes:number};
export const MIN_OVERLAP_HEADROOM_MIB=4096;
export const MAX_OVERLAP_PCM_BYTES=64*1024*1024;
export function overlapAdmission(a:OverlapAdmission):OverlapDecision{
 if(!a.enabled)return 'disabled';
 if(!a.eligible)return 'ineligible-job';
 if(!a.maxMode)return 'mode';
 if(!a.webgpu)return 'backend';
 if(a.deviceMemoryGiB===null||!Number.isFinite(a.deviceMemoryGiB)||a.deviceMemoryGiB<8||a.logicalProcessors===null||!Number.isFinite(a.logicalProcessors)||a.logicalProcessors<4)return 'device-hints';
 if(a.availableMiB!==null&&(!Number.isFinite(a.availableMiB)||a.availableMiB<MIN_OVERLAP_HEADROOM_MIB||a.availableMiB>1048576))return 'headroom';
 if(!Number.isSafeInteger(a.pcmBytes)||a.pcmBytes<4||a.pcmBytes>MAX_OVERLAP_PCM_BYTES)return 'pcm-limit';
 return 'admitted';
}
export function readOverlapRequest(hash=typeof location==='undefined'?'':location.hash){
 const p=new URLSearchParams(hash.replace(/^#/,''));
 const headroom=p.get('speaker-headroom-mb');
 return {enabled:p.get('speaker-overlap')!=='0',availableMiB:headroom===null?null:Number(headroom)};
}
// Cancel one trial on two comparable, sustained decoder slowdowns. This is
// a host-observed performance guard, not a RAM or GPU-utilization meter.
export class SpeakerOverlapGuard{
 private slowWindows=0;
 constructor(private readonly baseline:DecoderHealth|null){}
 observe(health:DecoderHealth|null):boolean{
  const b=this.baseline;
  const comparable=Boolean(b&&health&&b.generation===health.generation&&b.visibility===health.visibility&&b.medianMs>0);
  const slow=Boolean(comparable&&b&&health&&health.medianMs>=Math.max(b.medianMs*1.8,b.medianMs+50));
  this.slowWindows=slow?this.slowWindows+1:0;
  return this.slowWindows>=2;
 }
}
