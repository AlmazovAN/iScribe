// D-03: admission is deliberately conservative; browser deviceMemory is
// rounded installed RAM, not live free RAM. Operator headroom is a baseline
// observation, never presented as a live measurement.
export type OverlapDecision='disabled'|'ineligible-job'|'mode'|'backend'|'device-hints'|'headroom'|'pcm-limit'|'cache'|'admitted';
export type OverlapAdmission={enabled:boolean;eligible:boolean;maxMode:boolean;webgpu:boolean;deviceMemoryGiB:number|null;logicalProcessors:number|null;availableMiB:number;pcmBytes:number};
export const MIN_OVERLAP_HEADROOM_MIB=4096;
export const MAX_OVERLAP_PCM_BYTES=64*1024*1024;
export function overlapAdmission(a:OverlapAdmission):OverlapDecision{
 if(!a.enabled)return 'disabled';
 if(!a.eligible)return 'ineligible-job';
 if(!a.maxMode)return 'mode';
 if(!a.webgpu)return 'backend';
 if(a.deviceMemoryGiB===null||!Number.isFinite(a.deviceMemoryGiB)||a.deviceMemoryGiB<8||a.logicalProcessors===null||!Number.isFinite(a.logicalProcessors)||a.logicalProcessors<4)return 'device-hints';
 if(!Number.isFinite(a.availableMiB)||a.availableMiB<MIN_OVERLAP_HEADROOM_MIB||a.availableMiB>1048576)return 'headroom';
 if(!Number.isSafeInteger(a.pcmBytes)||a.pcmBytes<4||a.pcmBytes>MAX_OVERLAP_PCM_BYTES)return 'pcm-limit';
 return 'admitted';
}
export function readOverlapRequest(hash=typeof location==='undefined'?'':location.hash){
 const p=new URLSearchParams(hash.replace(/^#/,''));
 return {enabled:p.get('speaker-overlap')==='1',availableMiB:Number(p.get('speaker-headroom-mb')??0)};
}
