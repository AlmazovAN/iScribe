export function supportsWhisperOptimizations(model:string|null):boolean{
 return model==='whisper-small'||model==='whisper-base';
}
// Max mode enables bounded trials; explicit opt-out preserves the legacy path.
export function computeTrialEnabled(hash:string,mode:string|undefined,disabled=false):boolean{
 return !disabled&&mode==='max'&&new URLSearchParams(hash.replace(/^#/,'')).get('compute-trial')!=='0';
}
export const computeMetricKeys=['singleChunkRequested','singleChunkApplied','asrPipelineCalls','generateCalls','encoderGpuRequested','encoderGpuOptionApplied','encoderGpuInitFallbacks'] as const;
export type ComputeMetrics=Partial<Record<typeof computeMetricKeys[number],number>>;
export type SpeakerComputeObservation={requested:boolean;attached:boolean;attempts:number;accepted:number;fallbacks:number;calibrations:number;singleCalls:number;batchMs:number;singleMs:number;fallbackReason:number};
export function readSpeakerCompute(value:unknown):SpeakerComputeObservation|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Partial<SpeakerComputeObservation>;
 if(typeof v.requested!=='boolean'||typeof v.attached!=='boolean')return null;
 const out:SpeakerComputeObservation={requested:v.requested,attached:v.attached,attempts:0,accepted:0,fallbacks:0,calibrations:0,singleCalls:0,batchMs:0,singleMs:0,fallbackReason:0};
 for(const k of ['attempts','accepted','fallbacks','calibrations','singleCalls','batchMs','singleMs','fallbackReason'] as const){
  const n=v[k];if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0)return null;out[k]=n;
 }
 if(out.accepted>out.attempts||out.calibrations>out.attempts||out.fallbacks>out.attempts||out.fallbackReason>3)return null;
 return out;
}
