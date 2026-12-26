// Successful-window wall-time breakdown, not CPU/GPU busy time or operator placement.
const timings=['workerMs','melMs','encoderMs','frameCopyMs','decoderMs','jointMs','argmaxMs','formatMs'] as const;
const counts=['pcmSamples','melFrames','encodedFrames','encodedValues','decoderCalls','jointCalls','logitValues'] as const;
import {readGigaOrtSample,type GigaOrtSample} from './gigaOrtProfile';
import type {GigaEncoderPrecision} from './gigaTrial';
export type GigaComputeObservation={version:1;encoderBackend:'wasm'|'webgpu';encoderPrecision?:GigaEncoderPrecision;encoderRequested?:GigaEncoderPrecision;encoderFallback?:'gpu-init'|'download-or-validation';rnntPath?:'cpu'|'gpu-resident';residentFallback?:'initialization'|'execution'|'token-mismatch'|'slower';residentTrialMs?:number;referenceTrialMs?:number;encoderInputBuildMs?:number;encoderRunMs?:number;encoderInputDisposeMs?:number;encoderDataAccessMs?:number;encoderOutputDisposeMs?:number;encoderOutputLocation?:'cpu'|'gpu-buffer'|'other';encoderOutputBytes?:number;ortSample?:GigaOrtSample}&Record<typeof timings[number]|typeof counts[number],number>;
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
 if(v.encoderPrecision==='int8'||v.encoderPrecision==='fp16')result.encoderPrecision=v.encoderPrecision;
 if(v.encoderRequested==='int8'||v.encoderRequested==='fp16')result.encoderRequested=v.encoderRequested;
 if(v.encoderFallback==='gpu-init'||v.encoderFallback==='download-or-validation')result.encoderFallback=v.encoderFallback;
 if(v.rnntPath==='cpu'||v.rnntPath==='gpu-resident')result.rnntPath=v.rnntPath;
 if(v.residentFallback==='initialization'||v.residentFallback==='execution'||v.residentFallback==='token-mismatch'||v.residentFallback==='slower')result.residentFallback=v.residentFallback;
 for(const key of ['residentTrialMs','referenceTrialMs','encoderInputBuildMs','encoderRunMs','encoderInputDisposeMs','encoderDataAccessMs','encoderOutputDisposeMs'] as const){const n=v[key];if(typeof n==='number'&&Number.isFinite(n)&&n>=0)result[key]=n}
 if(v.encoderOutputLocation==='cpu'||v.encoderOutputLocation==='gpu-buffer'||v.encoderOutputLocation==='other')result.encoderOutputLocation=v.encoderOutputLocation;
 if(typeof v.encoderOutputBytes==='number'&&Number.isSafeInteger(v.encoderOutputBytes)&&v.encoderOutputBytes>=0&&v.encoderOutputBytes<=2147483648)result.encoderOutputBytes=v.encoderOutputBytes;
 const ortSample=readGigaOrtSample(v.ortSample);if(ortSample)result.ortSample=ortSample;
 return result;
}
