import {StreamDecodeStalledError} from './activityWatchdog';
import {canRetryFfmpeg,FfmpegDecoderError} from '../decoderDiagnostics';
// Retry only inference/worker failures, never user cancellation, local storage
// errors or model/decode/download failures. One initial attempt plus one retry.
import {MAX_OPERATION_ATTEMPTS} from '../recoveryManager';
export const MAX_ASR_WINDOW_ATTEMPTS=MAX_OPERATION_ATTEMPTS;
type CodedError={code?:unknown;message?:unknown};
const NON_RETRYABLE=/\b(abort(?:ed)?|cancel(?:led)?|quota|storage|indexeddb|no.backend|model.load|network|fetch|decode|out.of.memory|allocation|permission|unavailable)\b/i;
const TRANSIENT=/\b(worker(?:\s+\w+){0,3}\s+(?:failed|crashed|terminated|exited)|gpu\s+(?:device\s+)?lost|device\s+lost|context\s+lost)\b/i;
// Allocation failure is retryable only when retiring a GPU session and
// moving to WASM; never retry the same exhausted CPU allocation.
export function gpuFailureReason(error:unknown):'gpu-device-lost'|'resource'|'gpu-unavailable'|null{
 if(!error||typeof error!=='object')return null;
 const {code,message,name}=error as CodedError&{name?:unknown};
 if(name==='AbortError'||name==='QuotaExceededError'||name==='NetworkError'||code==='aborted'||code==='storage-failed'||code==='checkpoint-integrity')return null;
 const text=typeof message==='string'?message:'';
 if(code==='gpu-device-lost'||code==='webgpu-device-lost'||/gpu\s+(?:device\s+)?lost|device\s+lost|context\s+lost/i.test(text))return 'gpu-device-lost';
 if(name==='GPUOutOfMemoryError'||code==='out-of-memory'||code==='allocation-failed'||/out.of.memory|allocation.failed|failed to allocate|not enough memory/i.test(text))return 'resource';
 if(code==='gpu-unavailable'||/WebGPU (?:не восстановлен|недоступен|unavailable|not available|not supported)|GPU adapter or device unavailable/i.test(text))return 'gpu-unavailable';
 return null;
}
export function isRetryableAsrError(error:unknown,backend?:string):boolean {
 if(backend==='webgpu'&&gpuFailureReason(error))return true;
 if(!error||typeof error!=='object')return false;
 const {code,message,name}=(error as CodedError&{name?:unknown});
 if(name==='AbortError'||name==='QuotaExceededError'||name==='NetworkError'||code==='aborted'||code==='storage-failed'||code==='checkpoint-integrity'||code==='audio-validation-failed'||code==='recovery-exhausted'||code==='worker-disposal-failed')return false;
 const text=typeof message==='string'?message:'';
 if(NON_RETRYABLE.test(text))return false;
 if(code==='worker-failed'||code==='transcribe-failed'||code==='gpu-device-lost'||code==='webgpu-device-lost')return true;
 return typeof code!=='string'&&TRANSIENT.test(text);
}
export function shouldRetryAsrWindow(error:unknown,attempt:number,backend?:string):boolean {
 return Number.isInteger(attempt)&&attempt>=1&&attempt<MAX_ASR_WINDOW_ATTEMPTS&&isRetryableAsrError(error,backend);
}
export function preferWasmAfterFailure(backend:string):boolean {
 // A degraded GPU/NPU inference graph must never silently reuse the same
 // backend on a recovery attempt. Keep WASM if WASM itself failed.
 return backend==='webnn'||backend==='webgpu'||backend==='wasm';
}


// A single recovery reopens the decoder, with whole or split strategy.
export const MAX_STREAM_WINDOW_RECOVERIES=1;
export const STREAM_SUBWINDOW_SAMPLES=5*16000;
// Proactive rotation is a resource policy, not an automatic recovery attempt.
export const DEFAULT_STREAM_ROTATE_WINDOWS=20;
export const MAX_STREAM_JOB_RECOVERIES=5;
export type StreamRecoveryState={window:number;windowRecoveries:number;totalRecoveries:number};
function retryableDecoderFailure(error:unknown,route:'full'|'windowed'):boolean{
 if(error instanceof FfmpegDecoderError&&error.diagnostic?.details.some(d=>d==='memory'||d==='unsupported-codec'||d==='missing-audio'||d==='command-option'||d==='input-protocol'||d==='invalid-container'||d==='io'))return false;
 return canRetryFfmpeg(error,route);
}
export function isRetryableFullDecodeError(error:unknown):boolean{return retryableDecoderFailure(error,'full')}
export function isRetryableStreamError(error:unknown):boolean{
 return error instanceof StreamDecodeStalledError&&(error.stage==='decode'||error.stage==='resample')||retryableDecoderFailure(error,'windowed');
}
export function reserveStreamRecovery(error:unknown,window:number,previous?:StreamRecoveryState):StreamRecoveryState|null{
 return isRetryableStreamError(error)?advanceStreamRecovery(window,previous):null;
}
export function advanceStreamRecovery(window:number,previous?:StreamRecoveryState):StreamRecoveryState|null{
 if(!Number.isSafeInteger(window)||window<1)return null;
 if(previous&&(!Number.isSafeInteger(previous.window)||previous.window<1||previous.window>window||
  !Number.isSafeInteger(previous.totalRecoveries)||previous.totalRecoveries<0||
  !Number.isSafeInteger(previous.windowRecoveries)||previous.windowRecoveries<0||
  previous.windowRecoveries>previous.totalRecoveries))return null;
 const total=previous?.totalRecoveries??0;
 const used=previous?.window===window?previous.windowRecoveries:0;
 if(total>=MAX_STREAM_JOB_RECOVERIES||used>=MAX_STREAM_WINDOW_RECOVERIES)return null;
 return {window,windowRecoveries:used+1,totalRecoveries:total+1};
}
