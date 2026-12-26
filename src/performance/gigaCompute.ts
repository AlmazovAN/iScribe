// Successful-window wall-time breakdown, not CPU/GPU busy time or operator placement.
const timings=['workerMs','melMs','encoderMs','frameCopyMs','decoderMs','jointMs','argmaxMs','formatMs'] as const;
const counts=['pcmSamples','melFrames','encodedFrames','encodedValues','decoderCalls','jointCalls','logitValues'] as const;
export type GigaComputeObservation={version:1;encoderBackend:'wasm'|'webgpu'}&Record<typeof timings[number]|typeof counts[number],number>;
export function emptyGigaCompute(encoderBackend:GigaComputeObservation['encoderBackend'],pcmSamples:number):GigaComputeObservation{
 return {version:1,encoderBackend,pcmSamples,workerMs:0,melMs:0,encoderMs:0,frameCopyMs:0,decoderMs:0,jointMs:0,argmaxMs:0,formatMs:0,melFrames:0,encodedFrames:0,encodedValues:0,decoderCalls:0,jointCalls:0,logitValues:0};
}
export function readGigaCompute(value:unknown):GigaComputeObservation|undefined{
 if(!value||typeof value!=='object')return;
 const v=value as Partial<GigaComputeObservation>;
 if(v.version!==1||(v.encoderBackend!=='wasm'&&v.encoderBackend!=='webgpu'))return;
 const result=emptyGigaCompute(v.encoderBackend,0);
 for(const key of timings){const n=v[key];if(typeof n!=='number'||!Number.isFinite(n)||n<0)return;result[key]=n}
 for(const key of counts){const n=v[key];if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0)return;result[key]=n}
 if(result.pcmSamples<320||result.pcmSamples>480000||result.decoderCalls>result.jointCalls)return;
 return result;
}
